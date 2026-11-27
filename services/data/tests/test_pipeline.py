"""Integration: real Mongo + Redis. Farm event -> field -> forecast -> alerts -> API."""

import json
import time
from datetime import UTC, datetime, timedelta

import jwt
import pytest
from agriex_common import Verifier
from agriex_data import db as dbmod
from agriex_data.alerts import run_once
from agriex_data.events import GROUP, STREAM, consume_once, ensure_group
from agriex_data.main import create_app
from agriex_data.settings import settings
from agriex_data.weather import Forecast, Hour
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from fastapi.testclient import TestClient
from redis.asyncio import Redis

pytestmark = pytest.mark.anyio
KEY = Ed25519PrivateKey.generate()


def event(field_id: str, owner: str, lat: float, at: str, name="P1") -> dict:
    data = {
        "farmId": "farm-1",
        "ownerId": owner,
        "fields": [
            {
                "fieldId": field_id,
                "name": name,
                "crop": "paddy",
                "centroid": {"lat": lat, "lng": 85.8},
            }
        ],
    }
    return {
        "eventId": "e-" + at,
        "type": "farm.upserted",
        "occurredAt": at,
        "data": json.dumps(data),
    }


class RainyProvider:
    """Forecast with heavy rain soon; counts calls to check grid-cell reuse."""

    def __init__(self):
        self.calls = 0

    async def forecast(self, lat, lng):
        self.calls += 1
        start = datetime.now(UTC).replace(minute=0, second=0, microsecond=0) + timedelta(hours=1)
        hours = [
            Hour(start + timedelta(hours=i), 30.0, 3.0 if i < 6 else 0.0, 25.0) for i in range(72)
        ]
        return Forecast("test", "Weather data by Test", hours)


@pytest.fixture
async def stores():
    mongo = dbmod.client(settings.mongodb_uri_data)
    db = mongo.get_default_database()
    await mongo.drop_database(db.name)
    await dbmod.ensure_indexes(db)
    redis = Redis.from_url(settings.redis_url, decode_responses=True)
    await redis.flushdb()
    yield db, redis
    await mongo.drop_database(db.name)
    await redis.aclose()
    await mongo.close()


async def test_consumes_farm_events_idempotently_and_ignores_stale(stores):
    db, redis = stores
    await ensure_group(redis)
    await redis.xadd(STREAM, event("f1", "owner-1", 20.27, "2026-11-27T10:00:00.000Z", name="new"))
    await redis.xadd(
        STREAM, event("f1", "owner-1", 20.27, "2026-11-27T10:00:00.000Z", name="new")
    )  # duplicate delivery
    await redis.xadd(
        STREAM, event("f1", "owner-1", 20.27, "2026-11-27T09:00:00.000Z", name="old")
    )  # arrives late
    assert await consume_once(redis, db, "t", block_ms=100) == 3

    docs = await db.fields.find().to_list()
    assert len(docs) == 1 and docs[0]["name"] == "new" and docs[0]["cell"] == "20.25:85.8"
    assert (await redis.xpending(STREAM, GROUP))["pending"] == 0


async def test_alert_run_reuses_forecasts_per_cell_and_replaces_stale_alerts(stores):
    db, redis = stores
    await ensure_group(redis)
    for fid, lat in [("f1", 20.27), ("f2", 20.26), ("f3", 20.40)]:  # f1+f2 share a cell
        await redis.xadd(STREAM, event(fid, "owner-1", lat, "2026-11-27T10:00:00.000Z"))
    await consume_once(redis, db, "t", block_ms=100)

    provider = RainyProvider()
    summary = await run_once(db, provider, redis)
    assert summary == {"fields": 3, "forecast_cells": 2, "alerts": 3, "provider_failures": 0}
    assert provider.calls == 2
    alerts = await db.alerts.find().to_list()
    assert {a["kind"] for a in alerts} == {"rain_skip_irrigation"}  # windy: no spray window

    # A later run whose forecast no longer has rain removes the now-untrue alerts.
    class Dry(RainyProvider):
        async def forecast(self, lat, lng):
            f = await super().forecast(lat, lng)
            return Forecast(
                f.source, f.attribution, [Hour(h.at, h.temp_c, 0.0, h.wind_kmh) for h in f.hours]
            )

    await run_once(db, Dry(), redis, now=datetime.now(UTC) + timedelta(minutes=1))
    assert await db.alerts.count_documents({}) == 0


async def test_only_one_run_at_a_time(stores):
    db, redis = stores
    await redis.set("lock:alerts:run", "someone-else", ex=60)
    assert await run_once(db, RainyProvider(), redis) == {"skipped": "another run holds the lock"}


async def test_api_returns_only_the_callers_alerts_with_attribution(stores):
    db, redis = stores
    await ensure_group(redis)
    await redis.xadd(
        STREAM, event("mine", "owner-1", 20.27, "2026-11-27T10:00:00.000Z", name="My plot")
    )
    await redis.xadd(STREAM, event("theirs", "owner-2", 20.27, "2026-11-27T10:00:00.000Z"))
    await consume_once(redis, db, "t", block_ms=100)
    await run_once(db, RainyProvider(), redis)

    verifier = Verifier("unused", "agriex-auth", "agriex", key_resolver=lambda _t: KEY.public_key())
    token = jwt.encode(
        {
            "sub": "owner-1",
            "roles": ["farmer"],
            "iss": "agriex-auth",
            "aud": "agriex",
            "exp": int(time.time()) + 300,
        },
        KEY,
        algorithm="EdDSA",
    )
    with TestClient(create_app(verifier, background=False, provider=RainyProvider())) as client:
        assert client.get("/alerts").status_code == 401
        body = client.get("/alerts", headers={"authorization": f"Bearer {token}"}).json()
    assert [a["fieldId"] for a in body["alerts"]] == ["mine"]
    # Times must carry an offset: a naive "00:30" would be shown to an IST farmer as 00:30, not 06:00.
    starts = datetime.fromisoformat(body["alerts"][0]["startsAt"])
    assert starts.utcoffset() is not None
    assert body["alerts"][0]["fieldName"] == "My plot"
    assert body["attribution"] == ["Weather data by Test"]
