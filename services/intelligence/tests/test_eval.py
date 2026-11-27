import json

from agriex_intelligence.answerers import StandInAnswerer
from agriex_intelligence.evaluate import run_eval
from conftest import FIXTURES

CASES = [
    json.loads(line)
    for line in (FIXTURES / "golden_fictional.jsonl").read_text().splitlines()
    if line.strip()
]


def test_baseline_on_the_fictional_golden_set(retriever):
    report = run_eval(CASES, retriever, StandInAnswerer(), 0.5)
    assert report.failures == []
    assert (report.retrieval_hit, report.escalation_correct, report.citations_verified) == (
        1.0,
        1.0,
        1.0,
    )


def test_eval_catches_a_threshold_that_never_escalates(retriever):
    report = run_eval(CASES, retriever, StandInAnswerer(), 0.0)
    assert report.escalation_correct < 1.0
    assert any("expected True" in p for f in report.failures for p in f["problems"])
