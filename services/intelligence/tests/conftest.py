import os

os.environ.setdefault(
    "MONGODB_URI_INTELLIGENCE",
    "mongodb://127.0.0.1:27018/agriex_intelligence_test?directConnection=true",
)
os.environ.setdefault("AUTH_URL", "http://unused")
os.environ.setdefault("JWT_ISSUER", "agriex-auth")
os.environ.setdefault("JWT_AUDIENCE", "agriex")
os.environ.setdefault("ADVISOR_MODEL", "stand-in")

from pathlib import Path

import pytest

FIXTURES = Path(__file__).parent / "fixtures"
GUIDE = FIXTURES / "corpus/fictional_testcrop_guide.md"


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
def retriever():
    """BM25 over the fictional guide, built without Mongo."""
    from agriex_intelligence.corpus import chunk_pages, read_pages
    from agriex_intelligence.retrieval import BM25Retriever, Passage

    title = "Testcrop: package of practices (fictional)"
    passages = [
        (
            Passage(
                f"doc:{n}",
                "doc",
                page,
                text,
                title,
                "Test Publisher",
                "https://example.invalid/guide",
                "extension_guide",
            ),
            ("testcrop",),
        )
        for n, (page, text) in enumerate(chunk_pages(read_pages(GUIDE)))
    ]
    return BM25Retriever(passages)
