import pytest
from agriex_intelligence.corpus import (
    CHUNK_CHARS,
    DocumentMeta,
    chunk_pages,
    ensure_indexes,
    ingest,
)
from agriex_intelligence.retrieval import BM25Retriever
from agriex_intelligence.settings import settings
from conftest import GUIDE
from pymongo import AsyncMongoClient

META = DocumentMeta(
    "Testcrop: package of practices (fictional)",
    "Test Publisher",
    "https://example.invalid/g",
    "CC0 test",
    ("testcrop",),
)


def test_provenance_is_mandatory():
    for field in ("title", "publisher", "url", "licence"):
        with pytest.raises(ValueError, match=field):
            DocumentMeta(**{**META.__dict__, field: " "})
    with pytest.raises(ValueError, match="crop"):
        DocumentMeta(**{**META.__dict__, "crops": ()})


def test_chunks_respect_size_and_keep_page_numbers():
    long_para = "word " * 2000
    chunks = chunk_pages(["short first page", f"para one\n\n{long_para}"])
    assert chunks[0] == (1, "short first page")
    assert all(p == 2 for p, _ in chunks[1:])
    assert all(len(t) <= CHUNK_CHARS * 1.5 for _, t in chunks)


@pytest.mark.anyio
async def test_ingest_is_idempotent_and_searchable():
    mongo = AsyncMongoClient(settings.mongodb_uri_intelligence, tz_aware=True)
    db = mongo.get_default_database()
    await mongo.drop_database(db.name)
    await ensure_indexes(db)
    first = await ingest(db, GUIDE, META)
    again = await ingest(db, GUIDE, META)
    assert first["status"] == "imported" and first["chunks"] >= 1
    assert again["status"] == "already imported"
    assert await db.chunks.count_documents({}) == first["chunks"]

    hits = (await BM25Retriever.load(db)).search("glimmer moth larvae", "testcrop")
    assert (
        hits
        and "Glimmer moth" in hits[0].passage.text
        and hits[0].passage.publisher == "Test Publisher"
    )
    await mongo.drop_database(db.name)
    await mongo.close()
