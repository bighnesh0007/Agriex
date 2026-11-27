import asyncio
import contextlib
import logging
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Annotated

import httpx
from agriex_common import Principal, Verifier, require_auth
from fastapi import Depends, FastAPI
from redis.asyncio import Redis

from . import db as dbmod
from .alerts import run_once
from .events import run_consumer
from .settings import settings
from .weather import OpenMeteo, WeatherProvider

log = logging.getLogger("agriex.data")


def create_app(
    verifier: Verifier, *, background: bool = True, provider: WeatherProvider | None = None
) -> FastAPI:
    state: dict = {}

    @contextlib.asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        mongo = dbmod.client(settings.mongodb_uri_data)
        database = mongo.get_default_database()
        redis = Redis.from_url(settings.redis_url, decode_responses=True)
        http = httpx.AsyncClient()
        await dbmod.ensure_indexes(database)
        state.update(
            db=database,
            redis=redis,
            provider=provider or OpenMeteo(settings.open_meteo_url, http, redis),
        )
        stop = asyncio.Event()
        tasks = []
        if background:
            tasks = [
                asyncio.create_task(run_consumer(redis, database, stop)),
                asyncio.create_task(_schedule(stop, state)),
            ]
        yield
        stop.set()
        for t in tasks:
            t.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        await http.aclose()
        await redis.aclose()
        await mongo.close()

    app = FastAPI(
        title="agriex-data",
        lifespan=lifespan,
        docs_url="/docs" if settings.node_env != "production" else None,
    )
    CurrentUser = Annotated[Principal, Depends(require_auth(verifier))]

    @app.get("/health")
    def health() -> dict:
        return {"ok": True, "service": "data"}

    @app.get("/alerts")
    async def alerts(user: CurrentUser) -> dict:
        cursor = (
            state["db"]
            .alerts.find(
                {"ownerId": user.user_id, "endsAt": {"$gt": datetime.now(UTC)}},
                {"_id": 0, "runId": 0, "ownerId": 0},
            )
            .sort("startsAt", 1)
            .limit(50)
        )
        items = [a async for a in cursor]
        names = {
            f["_id"]: f["name"]
            async for f in state["db"].fields.find({"ownerId": user.user_id}, {"name": 1})
        }
        for a in items:
            a["fieldName"] = names.get(a["fieldId"])
            a["startsAt"], a["endsAt"] = a["startsAt"].isoformat(), a["endsAt"].isoformat()
        # Attribution is a licence condition of Open-Meteo's data, so it travels with the alerts.
        attribution = sorted({a.pop("attribution") for a in items if "attribution" in a})
        return {"alerts": items, "attribution": attribution}

    return app


async def _schedule(stop: asyncio.Event, state: dict) -> None:
    while not stop.is_set():
        try:
            await run_once(state["db"], state["provider"], state["redis"])
        except Exception:
            log.exception("scheduled alert run failed")
        with contextlib.suppress(TimeoutError):
            await asyncio.wait_for(stop.wait(), timeout=settings.alert_interval_s)


app = create_app(Verifier(settings.jwks_url, settings.jwt_issuer, settings.jwt_audience))
