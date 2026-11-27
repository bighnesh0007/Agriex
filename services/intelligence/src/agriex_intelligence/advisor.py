"""retrieve → (maybe) answer → verify citations → answer or escalate."""

from dataclasses import dataclass, field
from datetime import UTC, datetime

from pymongo.asynchronous.database import AsyncDatabase

from .answerers import Answerer
from .retrieval import Hit, Retriever


@dataclass
class AdviceResult:
    answer: str
    grounding: float
    sources: list[dict]
    escalate: bool
    model: str
    reason: str | None = None
    hits: list[Hit] = field(default_factory=list)


def _verified(answer, hits: list[Hit]) -> list[tuple[Hit, str]]:
    """Keep only citations whose quoted text really is in the cited passage."""
    out = []
    for c in answer.citations:
        if (
            0 <= c.passage_index < len(hits)
            and c.cited_text.strip()
            and c.cited_text.strip() in hits[c.passage_index].passage.text
        ):
            out.append((hits[c.passage_index], c.cited_text.strip()))
    return out


def advise(
    question: str, crop: str, retriever: Retriever, answerer: Answerer, min_coverage: float
) -> AdviceResult:
    hits = retriever.search(question, crop)
    if not hits or hits[0].coverage < min_coverage:
        # No model is asked: with nothing relevant to ground on, any answer would be a guess.
        return AdviceResult("", 0.0, [], True, "none", "no_relevant_source", hits)

    answer = answerer.answer(question, crop, hits)
    cited = _verified(answer, hits)
    if answer.declined or not cited:
        return AdviceResult(
            "",
            0.0,
            [],
            True,
            answer.model,
            "declined" if answer.declined else "no_verified_citation",
            hits,
        )

    # Grounding: how much of the answer is quoted source text. A transparency signal,
    # not a calibrated probability of being correct.
    grounding = min(1.0, sum(len(q) for _, q in cited) / max(len(answer.text), 1))
    sources, seen = [], set()
    for hit, quote in cited:
        p = hit.passage
        if p.chunk_id in seen:
            continue
        seen.add(p.chunk_id)
        sources.append(
            {
                "title": p.title,
                "publisher": p.publisher,
                "url": p.url,
                "kind": p.kind,
                "page": p.page,
                "quote": quote,
            }
        )
    return AdviceResult(answer.text, round(grounding, 2), sources, False, answer.model, None, hits)


async def record_escalation(
    db: AsyncDatabase, owner_id: str, question: str, crop: str, result: AdviceResult
) -> None:
    await db.escalations.insert_one(
        {
            "ownerId": owner_id,
            "question": question,
            "crop": crop,
            "reason": result.reason,
            "candidateChunks": [h.passage.chunk_id for h in result.hits],
            "status": "open",
            "createdAt": datetime.now(UTC),
        }
    )
