import asyncio
import contextlib
import logging
from collections.abc import AsyncIterator
from typing import Annotated

from agriex_common import Principal, Verifier, require_auth
from fastapi import Depends, FastAPI
from pymongo import AsyncMongoClient

from .advisor import advise, record_escalation
from .answerers import Answerer, build_answerer
from .corpus import ensure_indexes
from .retrieval import BM25Retriever, Retriever
from .schemas import AdviceRequest, AdviceResponse, Source
from .settings import settings

log = logging.getLogger("agriex.intelligence")
REINDEX_EVERY_S = 300  # picks up newly imported guides without a restart


def create_app(
    verifier: Verifier,
    *,
    answerer: Answerer | None = None,
    retriever: Retriever | None = None,
    reindex: bool = True,
) -> FastAPI:
    state: dict = {
        "answerer": answerer or build_answerer(settings.advisor_model),
        "retriever": retriever,
    }

    @contextlib.asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        mongo = AsyncMongoClient(
            settings.mongodb_uri_intelligence, tz_aware=True, w="majority", journal=True
        )
        db = mongo.get_default_database()
        await ensure_indexes(db)
        state["db"] = db
        if state["retriever"] is None:
            state["retriever"] = await BM25Retriever.load(db)
        task = asyncio.create_task(_reindex_loop(db, state)) if reindex else None
        log.info("advisor ready: model=%s", state["answerer"].name)
        yield
        if task:
            task.cancel()
        await mongo.close()

    app = FastAPI(
        title="agriex-intelligence",
        lifespan=lifespan,
        docs_url="/docs" if settings.node_env != "production" else None,
    )
    CurrentUser = Annotated[Principal, Depends(require_auth(verifier))]

    @app.get("/health")
    def health() -> dict:
        return {"ok": True, "service": "intelligence"}

    @app.post("/advice", response_model=AdviceResponse)
    async def advice(body: AdviceRequest, user: CurrentUser) -> AdviceResponse:
        # Retrieval is CPU work and the Claude call is blocking I/O: keep both off the event loop.
        result = await asyncio.to_thread(
            advise,
            body.question,
            body.crop,
            state["retriever"],
            state["answerer"],
            settings.min_query_coverage,
        )
        if result.escalate:
            await record_escalation(state["db"], user.user_id, body.question, body.crop, result)
        answer = (
            result.answer
            or "We couldn't find this in our guides yet. Your question has been sent to an agronomist."
        )
        return AdviceResponse(
            answer=answer,
            grounding=result.grounding,
            confidence=result.grounding,
            sources=[Source(**s) for s in result.sources],
            escalate_to_expert=result.escalate,
            escalation_reason=result.reason,
            model=result.model,
        )

    return app


async def _reindex_loop(db, state: dict) -> None:
    while True:
        await asyncio.sleep(REINDEX_EVERY_S)
        try:
            state["retriever"] = await BM25Retriever.load(db)
        except Exception:
            log.exception("reindex failed; keeping the previous index")


app = create_app(Verifier(settings.jwks_url, settings.jwt_issuer, settings.jwt_audience))
