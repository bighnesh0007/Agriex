"""ClaudeAnswerer against a fake Anthropic API: request shape and response parsing, no real calls."""

import json

import anthropic
import httpx2
from agriex_intelligence.answerers import NOT_COVERED, ClaudeAnswerer


def fake_client(response_body: dict, seen: list):
    def handler(request: httpx2.Request) -> httpx2.Response:
        seen.append(request)
        return httpx2.Response(200, json=response_body)

    return anthropic.Anthropic(
        api_key="test-not-a-real-key",
        base_url="https://fake.invalid",
        http_client=anthropic.DefaultHttpxClient(transport=httpx2.MockTransport(handler)),
    )


def message(content: list, stop_reason="end_turn") -> dict:
    return {
        "id": "msg_test",
        "type": "message",
        "role": "assistant",
        "model": "claude-opus-5-5",
        "content": content,
        "stop_reason": stop_reason,
        "stop_sequence": None,
        "usage": {"input_tokens": 10, "output_tokens": 5},
    }


QUOTE = "Remove and burn the ringed leaves at first sight."
CITED = message(
    [
        {"type": "thinking", "thinking": "", "signature": "sig"},
        {
            "type": "text",
            "text": QUOTE,
            "citations": [
                {
                    "type": "char_location",
                    "cited_text": QUOTE,
                    "document_index": 0,
                    "document_title": "Guide (p. 1)",
                    "start_char_index": 0,
                    "end_char_index": len(QUOTE),
                }
            ],
        },
    ]
)


def test_request_uses_citations_fallbacks_and_explicit_effort(retriever):
    seen = []
    hits = retriever.search("zorblax purple rings", "testcrop")
    ClaudeAnswerer(fake_client(CITED, seen)).answer("purple rings?", "testcrop", hits)

    body = json.loads(seen[0].content)
    assert body["model"] == "claude-opus-5-5"
    assert body["fallbacks"] == "default"
    assert "server-side-fallback-2026-07-01" in seen[0].headers["anthropic-beta"]
    assert body["output_config"] == {"effort": "medium"}
    docs = [b for b in body["messages"][0]["content"] if b["type"] == "document"]
    assert len(docs) == len(hits) and all(d["citations"] == {"enabled": True} for d in docs)
    assert "thinking" not in body  # Opus 5.5 rejects disabled thinking; we leave the default


def test_parses_text_and_citations_skipping_thinking(retriever):
    hits = retriever.search("zorblax purple rings", "testcrop")
    a = ClaudeAnswerer(fake_client(CITED, [])).answer("purple rings?", "testcrop", hits)
    assert a.text == QUOTE and a.citations[0].cited_text == QUOTE and not a.declined


def test_not_covered_and_refusal_both_decline(retriever):
    hits = retriever.search("zorblax purple rings", "testcrop")
    nc = ClaudeAnswerer(fake_client(message([{"type": "text", "text": NOT_COVERED}]), [])).answer(
        "q", "testcrop", hits
    )
    refused = ClaudeAnswerer(fake_client(message([], stop_reason="refusal"), [])).answer(
        "q", "testcrop", hits
    )
    assert nc.declined and refused.declined
