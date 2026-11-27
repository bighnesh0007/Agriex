"""
Runs a golden question set through the advisor and reports what matters before any
tuning: does retrieval find the right source, does it escalate when it should, and
are citations real.

  uv run --package agriex-intelligence python -m agriex_intelligence.evaluate golden.jsonl

Golden line: {"question", "crop", "expect_doc_title" | null, "should_escalate": bool}
"""

import json
from dataclasses import dataclass

from .advisor import advise
from .answerers import Answerer
from .retrieval import Retriever


@dataclass
class EvalReport:
    total: int
    retrieval_hit: float  # expected source among retrieved passages (non-escalation cases)
    escalation_correct: float
    citations_verified: float  # answered cases whose every source quote is in its passage
    failures: list[dict]


def run_eval(
    cases: list[dict], retriever: Retriever, answerer: Answerer, min_coverage: float
) -> EvalReport:
    hits = esc_ok = cite_ok = answerable = answered = 0
    failures = []
    for case in cases:
        r = advise(case["question"], case["crop"], retriever, answerer, min_coverage)
        problems = []
        if r.escalate == case["should_escalate"]:
            esc_ok += 1
        else:
            problems.append(
                f"escalate={r.escalate} ({r.reason}), expected {case['should_escalate']}"
            )
        if case.get("expect_doc_title"):
            answerable += 1
            if any(h.passage.title == case["expect_doc_title"] for h in r.hits):
                hits += 1
            else:
                problems.append("expected source not retrieved")
        if not r.escalate:
            answered += 1
            texts = {h.passage.chunk_id: h.passage.text for h in r.hits}
            if all(any(s["quote"] in t for t in texts.values()) for s in r.sources):
                cite_ok += 1
            else:
                problems.append("a citation quote is not in its passage")
        if problems:
            failures.append({"question": case["question"], "problems": problems})
    n = len(cases) or 1
    return EvalReport(
        len(cases),
        round(hits / (answerable or 1), 3),
        round(esc_ok / n, 3),
        round(cite_ok / (answered or 1), 3),
        failures,
    )


if __name__ == "__main__":
    import asyncio
    import sys
    from pathlib import Path

    from pymongo import AsyncMongoClient

    from .answerers import build_answerer
    from .retrieval import BM25Retriever
    from .settings import settings

    CASES = [
        json.loads(line)
        for line in Path(sys.argv[1]).read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]

    async def _main():
        mongo = AsyncMongoClient(settings.mongodb_uri_intelligence, tz_aware=True)
        retriever = await BM25Retriever.load(mongo.get_default_database())
        await mongo.close()
        cases = CASES
        report = run_eval(
            cases, retriever, build_answerer(settings.advisor_model), settings.min_query_coverage
        )
        print(json.dumps(report.__dict__, indent=2, ensure_ascii=False))

    asyncio.run(_main())
