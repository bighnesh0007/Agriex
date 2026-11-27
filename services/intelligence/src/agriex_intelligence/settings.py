from typing import Literal

from agriex_common import ServiceSettings


class Settings(ServiceSettings):
    intelligence_port: int = 8001
    mongodb_uri_intelligence: str = (
        "mongodb://127.0.0.1:27018/agriex_intelligence?directConnection=true"
    )
    # "stand-in" quotes the best passage verbatim and costs nothing. "claude-opus-5-5"
    # calls the Anthropic API (credentials from the environment) and costs per question.
    advisor_model: Literal["stand-in", "claude-opus-5-5"] = "stand-in"
    # Share of the question's terms the best passage must contain before any model is
    # asked; below this the question goes straight to an agronomist.
    min_query_coverage: float = 0.5


settings = Settings()
settings.assert_safe_mongo_uri(settings.mongodb_uri_intelligence)
