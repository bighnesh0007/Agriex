"""
Keyword retrieval (BM25), in-process. Fine for thousands of passages; swap behind the
Retriever protocol for a vector index or a multilingual embedding model later.

Known limit: matching is by shared words, so a Hindi question will not find an
English passage until translation or multilingual embeddings are added.
"""

import math
from collections import Counter
from dataclasses import dataclass
from typing import Protocol

from pymongo.asynchronous.database import AsyncDatabase

from .text import tokens


@dataclass(frozen=True)
class Passage:
    chunk_id: str
    doc_id: str
    page: int
    text: str
    title: str
    publisher: str
    url: str
    kind: str


@dataclass(frozen=True)
class Hit:
    passage: Passage
    score: float
    coverage: float  # share of the query's terms present in the passage


class Retriever(Protocol):
    def search(self, query: str, crop: str | None, k: int = 4) -> list[Hit]: ...


class BM25Retriever:
    K1, B = 1.5, 0.75

    def __init__(self, passages: list[tuple[Passage, tuple[str, ...]]]):
        self.items = [(p, crops, Counter(tokens(p.text))) for p, crops in passages]
        n = len(self.items) or 1
        self.avg_len = sum(sum(c.values()) for _, _, c in self.items) / n
        df = Counter(t for _, _, c in self.items for t in c)
        self.idf = {t: math.log(1 + (n - d + 0.5) / (d + 0.5)) for t, d in df.items()}

    @classmethod
    async def load(cls, db: AsyncDatabase) -> "BM25Retriever":
        docs = {d["_id"]: d async for d in db.documents.find()}
        passages = []
        async for c in db.chunks.find(
            {"docId": {"$in": list(docs)}}
        ):  # skip orphans of failed imports
            d = docs[c["docId"]]
            passages.append(
                (
                    Passage(
                        c["_id"],
                        c["docId"],
                        c["page"],
                        c["text"],
                        d["title"],
                        d["publisher"],
                        d["url"],
                        d["kind"],
                    ),
                    tuple(c["crops"]),
                )
            )
        return cls(passages)

    def search(self, query: str, crop: str | None, k: int = 4) -> list[Hit]:
        q = list(dict.fromkeys(tokens(query)))
        if not q:
            return []
        hits = []
        for passage, crops, tf in self.items:
            if crop and crop.lower() not in crops:
                continue
            length = sum(tf.values())
            score = sum(
                self.idf.get(t, 0)
                * tf[t]
                * (self.K1 + 1)
                / (tf[t] + self.K1 * (1 - self.B + self.B * length / self.avg_len))
                for t in q
                if tf[t]
            )
            if score > 0:
                hits.append(Hit(passage, score, sum(1 for t in q if tf[t]) / len(q)))
        return sorted(hits, key=lambda h: h.score, reverse=True)[:k]
