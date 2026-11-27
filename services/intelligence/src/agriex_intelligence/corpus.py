"""
Importing agricultural guides. Every document must carry its provenance — who
published it, where it came from, and under what licence — because every answer
cites it back to the farmer.
"""

import hashlib
from dataclasses import dataclass
from pathlib import Path

from pymongo import ASCENDING
from pymongo.asynchronous.database import AsyncDatabase
from pypdf import PdfReader

CHUNK_CHARS = 900
OVERLAP_CHARS = 150
KINDS = ("extension_guide", "research", "dataset")

INDEXES = [
    ("chunks", [("docId", ASCENDING), ("n", ASCENDING)], {}),
    ("chunks", [("crops", ASCENDING)], {}),
    ("escalations", [("ownerId", ASCENDING), ("createdAt", ASCENDING)], {}),
]
SHARDING = {
    # _id is the document's content hash, so re-importing the same file is a no-op.
    "documents": {"shardKey": {"_id": "hashed"}},
    "chunks": {"shardKey": {"docId": "hashed"}},
    "escalations": {"shardKey": {"ownerId": "hashed"}},
}


@dataclass(frozen=True)
class DocumentMeta:
    title: str
    publisher: str
    url: str
    licence: str
    crops: tuple[str, ...]
    kind: str = "extension_guide"
    language: str = "en"

    def __post_init__(self):
        for name in ("title", "publisher", "url", "licence"):
            if not getattr(self, name).strip():
                raise ValueError(f"document {name} is required: answers cite it back to farmers")
        if self.kind not in KINDS:
            raise ValueError(f"kind must be one of {KINDS}")
        if not self.crops:
            raise ValueError("at least one crop is required")


def read_pages(path: Path) -> list[str]:
    """One string per page (PDF), or a single 'page' for text and Markdown."""
    if path.suffix.lower() == ".pdf":
        return [p.extract_text() or "" for p in PdfReader(path).pages]
    if path.suffix.lower() in (".txt", ".md"):
        return [path.read_text(encoding="utf-8")]
    raise ValueError(f"unsupported file type: {path.suffix}")


def chunk_pages(pages: list[str]) -> list[tuple[int, str]]:
    """(page number, text) passages of ~CHUNK_CHARS, split on paragraph boundaries where possible."""
    out: list[tuple[int, str]] = []
    for page_no, page in enumerate(pages, start=1):
        paras = [" ".join(p.split()) for p in page.split("\n\n") if p.strip()]
        buf = ""
        for para in paras:
            if buf and len(buf) + len(para) > CHUNK_CHARS:
                out.append((page_no, buf))
                buf = buf[-OVERLAP_CHARS:].split(" ", 1)[-1] + " " + para
            else:
                buf = f"{buf} {para}".strip()
            while len(buf) > CHUNK_CHARS * 1.5:  # a single giant paragraph
                out.append((page_no, buf[:CHUNK_CHARS]))
                buf = buf[CHUNK_CHARS - OVERLAP_CHARS :]
        if buf:
            out.append((page_no, buf))
    return out


async def ensure_indexes(db: AsyncDatabase) -> None:
    for coll, keys, opts in INDEXES:
        await db[coll].create_index(keys, **opts)


async def ingest(db: AsyncDatabase, path: Path, meta: DocumentMeta) -> dict:
    data = path.read_bytes()
    doc_id = hashlib.sha256(data).hexdigest()
    if await db.documents.find_one({"_id": doc_id}, {"_id": 1}):
        return {"docId": doc_id, "chunks": 0, "status": "already imported"}
    passages = chunk_pages(read_pages(path))
    if not passages:
        raise ValueError("no extractable text (scanned PDF? needs OCR first)")
    await db.chunks.insert_many(
        [
            {
                "_id": f"{doc_id}:{n}",
                "docId": doc_id,
                "n": n,
                "page": page,
                "text": text,
                "crops": list(meta.crops),
                "language": meta.language,
            }
            for n, (page, text) in enumerate(passages)
        ]
    )
    # Document last: a crash mid-import leaves orphan chunks that a retry overwrites,
    # never a document that looks complete but isn't.
    await db.documents.insert_one(
        {
            "_id": doc_id,
            "file": path.name,
            **meta.__dict__,
            "crops": list(meta.crops),
            "chunkCount": len(passages),
        }
    )
    return {"docId": doc_id, "chunks": len(passages), "status": "imported"}
