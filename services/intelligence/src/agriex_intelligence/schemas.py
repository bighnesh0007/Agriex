from typing import Literal

from pydantic import BaseModel, Field


class AdviceRequest(BaseModel):
    crop: str = Field(min_length=1, max_length=60)
    question: str = Field(min_length=3, max_length=2000)
    locale: str = Field(default="en", max_length=10)
    field_id: str | None = None


class Source(BaseModel):
    title: str
    publisher: str | None = None
    url: str | None = None
    kind: Literal["dataset", "research", "extension_guide", "expert"]
    page: int | None = None
    quote: str | None = None  # the exact passage the answer relies on


class AdviceResponse(BaseModel):
    """
    Every answer carries its sources and says when a human should look instead.
    The shape is the contract; the model behind it can change.
    """

    answer: str
    # Share of the answer that is quoted source text — a transparency signal, NOT a
    # probability of being right.
    grounding: float = Field(ge=0, le=1)
    # Deprecated alias of `grounding`, kept while older clients still read it.
    confidence: float = Field(ge=0, le=1)
    sources: list[Source]
    escalate_to_expert: bool
    escalation_reason: str | None = None
    model: str
