from typing import Literal

from agriex_common import ServiceSettings


class Settings(ServiceSettings):
    intelligence_port: int = 8001
    mongodb_uri_intelligence: str = (
        "mongodb://127.0.0.1:27018/agriex_intelligence?directConnection=true"
    )
    # stand-in: quotes the best passage verbatim (free, can't reason — development only).
    # groq: an open model on Groq's free tier via its OpenAI-compatible API. Its terms say
    #   inputs aren't retained or used for training. Free limits are small (about 1,000
    #   requests/day and 8,000 tokens/minute on the 120B model).
    # claude-opus-5-5: paid upgrade; never used unless selected.
    advisor_model: Literal["stand-in", "groq", "claude-opus-5-5"] = "stand-in"
    groq_api_key: str | None = None
    llm_base_url: str = "https://api.groq.com/openai/v1"
    llm_model: str = "openai/gpt-oss-120b"  # production model with strict JSON-schema output

    # Speech-to-text and translation. "stand-in" = not configured: voice input reports
    # that clearly and text questions are searched untranslated.
    speech_provider: Literal["stand-in", "groq-whisper", "bhashini"] = "stand-in"
    translation_provider: Literal["stand-in", "bhashini"] = "stand-in"
    bhashini_user_id: str | None = None
    bhashini_api_key: str | None = None
    # Share of the question's terms the best passage must contain before any model is
    # asked; below this the question goes straight to an agronomist.
    min_query_coverage: float = 0.5


settings = Settings()
settings.assert_safe_mongo_uri(settings.mongodb_uri_intelligence)
