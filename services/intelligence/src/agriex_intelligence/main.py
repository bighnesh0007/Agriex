import asyncio
import contextlib
import logging
from collections.abc import AsyncIterator
from typing import Annotated

from agriex_common import Principal, Verifier, require_auth
from fastapi import Depends, FastAPI, File, Form, HTTPException, UploadFile
from pymongo import AsyncMongoClient

from .advisor import advise, record_escalation
from .answerers import Answerer, build_answerer
from .corpus import ensure_indexes
from .language import (
    AUDIO_TYPES,
    MAX_AUDIO_BYTES,
    SUPPORTED_LANGUAGES,
    LanguageServiceError,
    SpeechNotConfigured,
    SpeechToText,
    Translator,
    build_speech,
    build_translator,
)
from .retrieval import BM25Retriever, Retriever
from .schemas import AdviceRequest, AdviceResponse, Source, VoiceAdviceResponse
from .settings import settings

log = logging.getLogger("agriex.intelligence")
REINDEX_EVERY_S = 300  # picks up newly imported guides without a restart
ESCALATED = "We couldn't find this in our guides yet. Your question has been sent to an agronomist."


def create_app(
    verifier: Verifier,
    *,
    answerer: Answerer | None = None,
    retriever: Retriever | None = None,
    speech: SpeechToText | None = None,
    translator: Translator | None = None,
    reindex: bool = True,
) -> FastAPI:
    state: dict = {
        "answerer": answerer or build_answerer(settings.advisor_model),
        "retriever": retriever,
        "speech": speech or build_speech(settings.speech_provider, settings),
        "translator": translator or build_translator(settings.translation_provider, settings),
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
        log.info(
            "advisor ready: model=%s speech=%s translation=%s",
            state["answerer"].name,
            state["speech"].name,
            state["translator"].name,
        )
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

    async def translate(text: str, source: str, target: str) -> tuple[str, bool]:
        """(text, translated?) — a failed translation degrades to the original text."""
        if source == target or not text:
            return text, True
        try:
            out = await state["translator"].translate(text, source, target)
            return out, state["translator"].name != "stand-in"
        except LanguageServiceError:
            log.warning(
                "translation %s->%s failed; using untranslated text", source, target, exc_info=True
            )
            return text, False

    async def answer(question: str, crop: str, language: str, user: Principal) -> dict:
        # Guides are mostly English: search in English, answer in the farmer's language.
        question_en, q_ok = await translate(question, language, "en")
        result = await asyncio.to_thread(
            advise,
            question_en,
            crop,
            state["retriever"],
            state["answerer"],
            settings.min_query_coverage,
        )
        if result.escalate:
            await record_escalation(state["db"], user.user_id, question, crop, result)
        text, a_ok = await translate(result.answer or ESCALATED, "en", language)
        return {
            "answer": text,
            "grounding": result.grounding,
            "confidence": result.grounding,
            "sources": [Source(**s) for s in result.sources],
            "escalate_to_expert": result.escalate,
            "escalation_reason": result.reason,
            "model": result.model,
            "language": language,
            "question_en": question_en if language != "en" else None,
            "translated": q_ok and a_ok,
        }

    @app.get("/health")
    def health() -> dict:
        return {"ok": True, "service": "intelligence"}

    @app.post("/advice", response_model=AdviceResponse)
    async def advice(body: AdviceRequest, user: CurrentUser) -> AdviceResponse:
        return AdviceResponse(**await answer(body.question, body.crop, body.locale, user))

    @app.post("/voice/ask", response_model=VoiceAdviceResponse)
    async def voice_ask(
        user: CurrentUser,
        audio: Annotated[UploadFile, File()],
        crop: Annotated[str, Form(min_length=1, max_length=60)],
        language: Annotated[str, Form()] = "hi",
    ) -> VoiceAdviceResponse:
        if language not in SUPPORTED_LANGUAGES:
            raise HTTPException(422, f"language must be one of {SUPPORTED_LANGUAGES}")
        content_type = (audio.content_type or "").split(";")[0]
        if content_type not in AUDIO_TYPES:
            raise HTTPException(415, "unsupported audio type")
        data = await audio.read(MAX_AUDIO_BYTES + 1)
        if len(data) > MAX_AUDIO_BYTES:
            raise HTTPException(413, "audio too long; ask one short question")
        if not data:
            raise HTTPException(422, "empty audio")
        try:
            transcript = await state["speech"].transcribe(data, content_type, language)
        except SpeechNotConfigured:
            raise HTTPException(503, "speech_to_text_not_configured") from None
        except LanguageServiceError:
            log.warning("speech-to-text failed", exc_info=True)
            raise HTTPException(502, "speech_to_text_failed") from None
        if len(transcript) < 3:
            raise HTTPException(422, "could_not_hear_a_question")
        return VoiceAdviceResponse(
            transcript=transcript, **await answer(transcript, crop, language, user)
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
