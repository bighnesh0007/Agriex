"""OpenAI-compatible answerer (Groq default) against a fake chat-completions server."""

import json

import httpx
from agriex_intelligence.advisor import advise
from agriex_intelligence.llm import OpenAICompatibleAnswerer

QUOTE = "Remove and burn the ringed leaves at first sight."


def fake(content=None, status=200, seen=None):
    def handler(request: httpx.Request) -> httpx.Response:
        if seen is not None:
            seen.append(request)
        if status != 200:
            return httpx.Response(status, json={"error": {"message": "rate limited"}})
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "role": "assistant",
                            "content": content if isinstance(content, str) else json.dumps(content),
                        }
                    }
                ]
            },
        )

    return OpenAICompatibleAnswerer(
        "https://fake.invalid/openai/v1",
        "openai/gpt-oss-120b",
        "test-key",
        httpx.Client(transport=httpx.MockTransport(handler)),
    )


def test_request_asks_for_strict_json_schema_and_numbers_passages(retriever):
    seen = []
    hits = retriever.search("zorblax purple rings", "testcrop")
    fake(
        {"covered": True, "answer": QUOTE, "citations": [{"passage": 1, "quote": QUOTE}]}, seen=seen
    ).answer("purple rings?", "testcrop", hits)
    req = seen[0]
    body = json.loads(req.content)
    assert (
        req.url.path == "/openai/v1/chat/completions"
        and req.headers["authorization"] == "Bearer test-key"
    )
    assert body["model"] == "openai/gpt-oss-120b" and body["temperature"] == 0
    assert (
        body["response_format"]["type"] == "json_schema"
        and body["response_format"]["json_schema"]["strict"] is True
    )
    assert "[1] Testcrop" in body["messages"][1]["content"]


def test_valid_cited_answer_passes_verification(retriever):
    a = fake({"covered": True, "answer": QUOTE, "citations": [{"passage": 1, "quote": QUOTE}]})
    r = advise("zorblax blight purple rings what to do", "testcrop", retriever, a, 0.5)
    assert not r.escalate and r.sources[0]["quote"] == QUOTE and r.model == "openai/gpt-oss-120b"


def test_invented_quote_is_caught_by_the_verifier(retriever):
    a = fake(
        {
            "covered": True,
            "answer": "Spray 5 litres per acre.",
            "citations": [{"passage": 1, "quote": "Spray 5 litres per acre."}],
        }
    )
    assert (
        advise("zorblax blight purple rings", "testcrop", retriever, a, 0.5).reason
        == "no_verified_citation"
    )


def test_not_covered_rate_limit_and_garbage_all_escalate(retriever):
    for answerer in (
        fake({"covered": False, "answer": "NOT_COVERED", "citations": []}),
        fake(status=429),  # free-tier limit reached
        fake("this is not json"),
    ):
        r = advise("zorblax blight purple rings", "testcrop", retriever, answerer, 0.5)
        assert r.escalate and r.reason == "declined"


def test_requires_an_api_key():
    try:
        OpenAICompatibleAnswerer("https://x", "m", None)
    except ValueError as e:
        assert "API key" in str(e)
    else:
        raise AssertionError("expected ValueError")
