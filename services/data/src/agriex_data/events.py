"""Consumes farm events from core and keeps this service's own copy of field locations."""

import asyncio
import json
import logging
import socket
from datetime import datetime

from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import DuplicateKeyError
from redis.asyncio import Redis
from redis.exceptions import ResponseError

from .weather import snap

log = logging.getLogger("agriex.data.events")

STREAM = "agriex:farms:v1"  # must match STREAMS.farms in packages/node-common/src/events.ts
GROUP = "data"


async def ensure_group(redis: Redis) -> None:
    try:
        # From the start of the stream, so a fresh deployment backfills every farm still retained.
        await redis.xgroup_create(STREAM, GROUP, id="0", mkstream=True)
    except ResponseError as e:
        if "BUSYGROUP" not in str(e):
            raise


async def apply_event(db: AsyncDatabase, fields: dict[str, str]) -> None:
    if fields["type"] != "farm.upserted":
        return  # unknown types are skipped, so producers can add events first
    data = json.loads(fields["data"])
    at = datetime.fromisoformat(fields["occurredAt"])  # handles the trailing "Z" since 3.11
    for f in data["fields"]:
        lat, lng = f["centroid"]["lat"], f["centroid"]["lng"]
        doc = {
            "farmId": data["farmId"],
            "ownerId": data["ownerId"],
            "name": f["name"],
            "crop": f["crop"],
            "location": {"type": "Point", "coordinates": [lng, lat]},
            "cell": "{}:{}".format(*snap(lat, lng)),
            "eventAt": at,
        }
        try:
            # Only newer events win. If a newer one was applied already, the filter misses,
            # the upsert collides on _id, and this (stale or duplicate) event is dropped.
            await db.fields.update_one(
                {"_id": f["fieldId"], "eventAt": {"$lt": at}}, {"$set": doc}, upsert=True
            )
        except DuplicateKeyError:
            pass


async def consume_once(redis: Redis, db: AsyncDatabase, consumer: str, block_ms: int = 5000) -> int:
    """Reads one batch, applies it, and acks. Returns the number handled."""
    resp = await redis.xreadgroup(GROUP, consumer, {STREAM: ">"}, count=100, block=block_ms)
    handled = 0
    for _stream, entries in resp or []:
        for entry_id, fields in entries:
            await apply_event(db, fields)
            # Ack after applying: a crash in between redelivers, and apply_event is idempotent.
            await redis.xack(STREAM, GROUP, entry_id)
            handled += 1
    return handled


async def run_consumer(redis: Redis, db: AsyncDatabase, stop: asyncio.Event) -> None:
    await ensure_group(redis)
    consumer = socket.gethostname()
    while not stop.is_set():
        try:
            await consume_once(redis, db, consumer)
        except Exception:
            log.exception("farm event consumer failed; retrying")
            await asyncio.sleep(2)
