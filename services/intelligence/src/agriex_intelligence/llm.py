"""
Any OpenAI-compatible chat API (Groq by default; also Ollama, OpenRouter, ...).

Other providers have no built-in citations, so the model must return JSON naming
the passage number and the exact quote it relies on. Strict JSON-schema output
guarantees the shape; the advisor still verifies every quote against its passage.
"""

import json

import httpx

from .answerers import NOT_COVERED, Answer, Citation
from .retrieval import Hit

SCHEMA = {
    "type": "object",
    "properties": {
        "covered": {
            "type": "boolean",
            "description": "false if the passages do not answer the question",
        },
        "answer": {"type": "string"},
        "citations": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "passage": {
                        "type": "integer",
                        "description": "passage number as shown, starting at 1",
                    },
                    "quote": {
                        "type": "string",
                        "description": "exact text copied from that passage",
                    },
                },
                "required": ["passage", "quote"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["covered", "answer", "citations"],
    "additionalProperties": False,
}

SYSTEM_PROMPT = f"""You answer farmers' questions about their crops using only the numbered passages provided.

Reply in JSON matching the schema.
- If the passages do not answer the question, set "covered" to false, "answer" to "{NOT_COVERED}" and "citations" to []. An agronomist will take the question; a wrong answer can cost a farmer their crop.
- Otherwise answer in short plain sentences a farmer can act on, using only facts stated in the passages.
- For every fact you use, add a citation with the passage number and a quote copied exactly, word for word, from that passage.
- Never invent quantities, chemical names, doses or timings that are not in the passages."""


class OpenAICompatibleAnswerer:
    def __init__(
        self, base_url: str, model: str, api_key: str | None, http: httpx.Client | None = None
    ):
        if not api_key:
            raise ValueError("an API key is required for the LLM provider (e.g. GROQ_API_KEY)")
        self.name = model
        self.url = base_url.rstrip("/") + "/chat/completions"
        self.model, self.api_key = model, api_key
        self.http = http or httpx.Client(timeout=30)

    def answer(self, question: str, crop: str, hits: list[Hit]) -> Answer:
        passages = "\n\n".join(
            f"[{i + 1}] {h.passage.title}, p. {h.passage.page}\n{h.passage.text}"
            for i, h in enumerate(hits)
        )
        try:
            r = self.http.post(
                self.url,
                headers={"authorization": f"Bearer {self.api_key}"},
                json={
                    "model": self.model,
                    "temperature": 0,
                    "messages": [
                        {"role": "system", "content": SYSTEM_PROMPT},
                        {
                            "role": "user",
                            "content": f"Passages:\n\n{passages}\n\nCrop: {crop}\nQuestion: {question}",
                        },
                    ],
                    "response_format": {
                        "type": "json_schema",
                        "json_schema": {"name": "cited_answer", "strict": True, "schema": SCHEMA},
                    },
                },
            )
            r.raise_for_status()
            data = json.loads(r.json()["choices"][0]["message"]["content"])
        except (httpx.HTTPError, KeyError, IndexError, json.JSONDecodeError):
            # Rate limit (free tier), outage or malformed output: escalate, never guess.
            return Answer("", [], self.name, declined=True)

        if not data.get("covered") or data.get("answer", "").strip() in ("", NOT_COVERED):
            return Answer("", [], self.name, declined=True)
        citations = [
            Citation(c["passage"] - 1, c["quote"])
            for c in data.get("citations", [])
            if isinstance(c.get("passage"), int) and isinstance(c.get("quote"), str)
        ]
        return Answer(data["answer"].strip(), citations, self.name)
