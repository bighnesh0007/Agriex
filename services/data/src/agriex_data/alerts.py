"""Turns forecasts into stored alerts for every known field."""

import logging
import uuid
from dataclasses import asdict
from datetime import UTC, datetime

from pymongo import UpdateOne
from pymongo.asynchronous.database import AsyncDatabase
from redis.asyncio import Redis

from .rules import evaluate
from .weather import WeatherProvider

log = logging.getLogger("agriex.data.alerts")
LOCK_KEY = "lock:alerts:run"


async def run_once(
    db: AsyncDatabase, provider: WeatherProvider, redis: Redis, now: datetime | None = None
) -> dict:
    now = now or datetime.now(UTC)
    # One run at a time across all instances; the TTL frees the lock if a run dies.
    token = uuid.uuid4().hex
    if not await redis.set(LOCK_KEY, token, nx=True, ex=1800):
        return {"skipped": "another run holds the lock"}
    try:
        return await _run(db, provider, now)
    finally:
        if await redis.get(LOCK_KEY) == token:
            await redis.delete(LOCK_KEY)


async def _run(db: AsyncDatabase, provider: WeatherProvider, now: datetime) -> dict:
    fields_seen = cells = alerts_written = failures = 0
    forecasts: dict[str, object] = {}
    run_id = now.isoformat()
    async for field in db.fields.find({}, {"ownerId": 1, "location": 1, "cell": 1}):
        fields_seen += 1
        cell = field["cell"]
        if cell not in forecasts:
            lng, lat = field["location"]["coordinates"]
            try:
                forecasts[cell] = await provider.forecast(lat, lng)
                cells += 1
            except Exception:
                # One cell's provider failure must not stop alerts for everyone else.
                log.exception("forecast failed for cell %s", cell)
                forecasts[cell] = None
                failures += 1
        forecast = forecasts[cell]
        if forecast is None:
            continue

        drafts = evaluate(forecast, now)
        ops = [
            UpdateOne(
                {
                    "ownerId": field["ownerId"],
                    "fieldId": field["_id"],
                    "kind": d.kind,
                    "windowDate": d.starts_at.date().isoformat(),
                },
                {
                    "$set": {
                        **_stored(d),
                        "source": forecast.source,
                        "attribution": forecast.attribution,
                        "runId": run_id,
                    }
                },
                upsert=True,
            )
            for d in drafts
        ]
        if ops:
            await db.alerts.bulk_write(ops, ordered=False)
            alerts_written += len(ops)
        # Forecasts change: an upcoming alert this run didn't reproduce is no longer true.
        await db.alerts.delete_many(
            {
                "ownerId": field["ownerId"],
                "fieldId": field["_id"],
                "runId": {"$ne": run_id},
                "endsAt": {"$gt": now},
            }
        )
    summary = {
        "fields": fields_seen,
        "forecast_cells": cells,
        "alerts": alerts_written,
        "provider_failures": failures,
    }
    log.info("alert run %s", summary)
    return summary


def _stored(d) -> dict:
    """Mongo-friendly field names (camelCase like the rest of the API)."""
    raw = asdict(d)
    return {
        "kind": raw["kind"],
        "severity": raw["severity"],
        "startsAt": raw["starts_at"],
        "endsAt": raw["ends_at"],
        "params": raw["params"],
        "title": raw["title"],
        "message": raw["message"],
    }
