from agriex_data.db import INDEXES, SHARDING, shard_problems


def test_every_collection_is_shard_ready():
    assert shard_problems() == []
    assert {c for c, _, _ in INDEXES} <= set(SHARDING)
