from typing import Annotated

from agriex_common import Principal, Verifier, require_auth
from fastapi import Depends, FastAPI

from .schemas import AdviceRequest, AdviceResponse
from .settings import settings

# Below this, an answer goes to a human agronomist instead of being shown as fact.
ESCALATION_THRESHOLD = 0.6


def create_app(verifier: Verifier) -> FastAPI:
    app = FastAPI(
        title="agriex-intelligence", docs_url="/docs" if settings.node_env != "production" else None
    )
    CurrentUser = Annotated[Principal, Depends(require_auth(verifier))]

    @app.get("/health")
    def health() -> dict:
        return {"ok": True, "service": "intelligence"}

    @app.post("/advice", response_model=AdviceResponse)
    def advice(body: AdviceRequest, user: CurrentUser) -> AdviceResponse:
        # Placeholder model: returns a low-confidence answer so the escalation path is
        # exercised end to end until a real model is wired in.
        confidence = 0.3
        return AdviceResponse(
            answer=f"No model is connected yet for '{body.crop}'. Your question has been queued for an agronomist.",
            confidence=confidence,
            sources=[],
            escalate_to_expert=confidence < ESCALATION_THRESHOLD,
            model="placeholder-v0",
        )

    return app


app = create_app(Verifier(settings.jwks_url, settings.jwt_issuer, settings.jwt_audience))
