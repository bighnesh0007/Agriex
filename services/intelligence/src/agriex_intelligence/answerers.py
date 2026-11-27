"""
Answerers turn retrieved passages into a cited answer. Both implement the same
protocol; which one runs is settings.advisor_model.
"""

from dataclasses import dataclass
from typing import Protocol

import anthropic

from .retrieval import Hit
from .text import sentences, tokens


@dataclass(frozen=True)
class Citation:
    passage_index: int  # index into the hits passed to answer()
    cited_text: str


@dataclass(frozen=True)
class Answer:
    text: str
    citations: list[Citation]
    model: str
    declined: bool = False  # the answerer judged the passages insufficient, or refused


class Answerer(Protocol):
    name: str

    def answer(self, question: str, crop: str, hits: list[Hit]) -> Answer: ...


class StandInAnswerer:
    """
    Extractive: returns the single best-matching sentence from the top passage,
    verbatim, cited. Free and deterministic — for development, tests and as a
    no-cost fallback. It cannot rephrase, summarise or translate.
    """

    name = "stand-in-extractive"

    def answer(self, question: str, crop: str, hits: list[Hit]) -> Answer:
        if not hits:
            return Answer("", [], self.name, declined=True)
        q = set(tokens(question))
        best = max(
            sentences(hits[0].passage.text), key=lambda s: len(q & set(tokens(s))), default=""
        )
        if not best or not q & set(tokens(best)):
            return Answer("", [], self.name, declined=True)
        return Answer(best, [Citation(0, best)], self.name)


NOT_COVERED = "NOT_COVERED"

SYSTEM_PROMPT = f"""You answer farmers' questions about their crops using only the documents provided.

Rules:
- Use only facts stated in the documents. Cite the passages you rely on.
- If the documents do not answer the question, reply with exactly {NOT_COVERED} and nothing else. An agronomist will take the question; a wrong answer can cost a farmer their crop.
- Answer in the language of the question, in short plain sentences a farmer can act on. No headings or markdown.
- Never invent quantities, chemical names, doses or timings that are not in the documents."""


class ClaudeAnswerer:
    """Claude with Anthropic's built-in citations over the retrieved passages."""

    MODEL = "claude-opus-5-5"
    name = MODEL

    def __init__(self, client: anthropic.Anthropic | None = None):
        # Credentials come from the environment (ANTHROPIC_API_KEY or an `ant auth login` profile).
        self.client = client or anthropic.Anthropic()

    def answer(self, question: str, crop: str, hits: list[Hit]) -> Answer:
        documents = [
            {
                "type": "document",
                "source": {"type": "text", "media_type": "text/plain", "data": h.passage.text},
                "title": f"{h.passage.title} (p. {h.passage.page})",
                "citations": {"enabled": True},
            }
            for h in hits
        ]
        response = self.client.beta.messages.create(
            model=self.MODEL,
            max_tokens=2048,
            system=SYSTEM_PROMPT,
            # Opus 5.5 defaults to medium; set it explicitly so a default change can't
            # silently alter cost or quality. Tune against the eval set, not by feel.
            output_config={"effort": "medium"},
            # On a policy decline the API retries on its default fallback model rather than
            # returning nothing; a decline that survives is escalated below.
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
            messages=[
                {
                    "role": "user",
                    "content": [
                        *documents,
                        {"type": "text", "text": f"Crop: {crop}\nQuestion: {question}"},
                    ],
                }
            ],
        )
        if response.stop_reason == "refusal":
            return Answer("", [], response.model, declined=True)

        text, citations = [], []
        for block in response.content:  # thinking blocks are skipped; only text is the answer
            if block.type != "text":
                continue
            text.append(block.text)
            for c in block.citations or []:
                if c.type == "char_location":
                    citations.append(Citation(c.document_index, c.cited_text))
        answer = "".join(text).strip()
        if answer == NOT_COVERED or not answer:
            return Answer("", [], response.model, declined=True)
        return Answer(answer, citations, response.model)


def build_answerer(model: str) -> Answerer:
    if model == "stand-in":
        return StandInAnswerer()
    if model == "groq":
        from .llm import OpenAICompatibleAnswerer
        from .settings import settings

        return OpenAICompatibleAnswerer(
            settings.llm_base_url, settings.llm_model, settings.groq_api_key
        )
    return ClaudeAnswerer()
