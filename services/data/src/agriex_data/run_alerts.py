"""One alert run now, outside the schedule: `uv run --package agriex-data python -m agriex_data.run_alerts`."""

import asyncio
import json

import httpx
from redis.asyncio import Redis

from . import db as dbmod
from .alerts import run_once
from .settings import settings
from .weather import OpenMeteo


async def main() -> None:
    mongo = dbmod.client(settings.mongodb_uri_data)
    redis = Redis.from_url(settings.redis_url, decode_responses=True)
    async with httpx.AsyncClient() as http:
        print(
            json.dumps(
                await run_once(
                    mongo.get_default_database(),
                    OpenMeteo(settings.open_meteo_url, http, redis),
                    redis,
                )
            )
        )
    await redis.aclose()
    await mongo.close()


asyncio.run(main())
