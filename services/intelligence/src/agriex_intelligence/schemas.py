from typing import Literal

from pydantic import BaseModel, Field


class AdviceRequest(BaseModel):
    crop: str = Field(min_length=1, max_length=60)
    question: str = Field(min_length=3, max_length=2000)
    locale: str = Field(default="en", max_length=10)
    field_id: str | None = None


class Source(BaseModel):
    title: str
    url: str | None = None
    kind: Literal["dataset", "research", "extension_guide", "expert"]


class AdviceResponse(BaseModel):
    """
    Every AI answer carries its confidence and its sources, and says when a human
    should look. This shape is the contract; models behind it can change freely.
    """

    answer: str
    confidence: float = Field(ge=0, le=1)
    sources: list[Source]
    escalate_to_expert: bool
    model: str
