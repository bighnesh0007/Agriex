"""Mongo access for the data service. Mirrors node-common's mongoOptions()."""

from pymongo import ASCENDING, AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

# Majority-acknowledged writes, primary reads — same policy as the Node services.
# tz_aware: pymongo otherwise returns naive datetimes, which serialise without an
# offset and get shown as local time on phones (an 06:00 IST window became "00:30").
CLIENT_OPTIONS = {
    "tz_aware": True,
    "w": "majority",
    "journal": True,
    "readPreference": "primary",
    "retryWrites": True,
    "retryReads": True,
}

# (collection, keys, options). The source of truth for indexes and the shard check.
INDEXES = [
    ("fields", [("ownerId", ASCENDING)], {}),
    ("fields", [("cell", ASCENDING)], {}),
    (
        "alerts",
        [
            ("ownerId", ASCENDING),
            ("fieldId", ASCENDING),
            ("kind", ASCENDING),
            ("windowDate", ASCENDING),
        ],
        {"unique": True},
    ),
    ("alerts", [("ownerId", ASCENDING), ("endsAt", ASCENDING)], {}),
]

# Decided now so sharding later is config, not migration (see node-common shardProblems).
SHARDING = {
    # _id is the fieldId from core, so a hashed _id keeps one field on one shard.
    "fields": {"shardKey": {"_id": "hashed"}},
    # Every read is "my alerts"; ranged on owner so the dedupe unique index can include the key.
    "alerts": {"shardKey": {"ownerId": 1, "fieldId": 1}},
}


def client(uri: str) -> AsyncMongoClient:
    return AsyncMongoClient(uri, **CLIENT_OPTIONS)


async def ensure_indexes(db: AsyncDatabase) -> None:
    for coll, keys, opts in INDEXES:
        await db[coll].create_index(keys, **opts)


def shard_problems() -> list[str]:
    """Unique indexes must start with the shard key, and hashed keys allow none."""
    problems = []
    for coll, keys, opts in INDEXES:
        decision = SHARDING.get(coll)
        if decision is None:
            problems.append(f"{coll}: no shard decision")
            continue
        if not opts.get("unique"):
            continue
        key = decision["shardKey"]
        if "hashed" in key.values():
            problems.append(
                f"{coll}: unique index {keys} can't be enforced with a hashed shard key"
            )
        elif [k for k, _ in keys[: len(key)]] != list(key):
            problems.append(f"{coll}: unique index {keys} must start with shard key {key}")
    return problems
