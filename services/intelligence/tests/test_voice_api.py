"""The /voice/ask and translated /advice paths, with fake speech, translation and model."""

import time

import jwt
from agriex_common import Verifier
from agriex_intelligence.answerers import StandInAnswerer
from agriex_intelligence.language import LanguageServiceError, StandInSpeechToText
from agriex_intelligence.main import create_app
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from fastapi.testclient import TestClient

KEY = Ed25519PrivateKey.generate()
AUTH = {
    "authorization": "Bearer "
    + jwt.encode(
        {
            "sub": "u1",
            "roles": ["farmer"],
            "iss": "agriex-auth",
            "aud": "agriex",
            "exp": int(time.time()) + 300,
        },
        KEY,
        algorithm="EdDSA",
    )
}
HINDI = "निचली पत्तियों पर बैंगनी छल्ले, क्या करूं?"


class FakeSpeech:
    name = "fake"

    async def transcribe(self, audio, content_type, language):
        return HINDI


class FakeTranslator:
    name = "fake"

    def __init__(self, fail=False):
        self.fail = fail

    async def translate(self, text, source, target):
        if self.fail:
            raise LanguageServiceError("down")
        return (
            "purple rings on the lower leaves what should I do"
            if target == "en"
            else f"[{target}] {text}"
        )


def client(retriever, speech=None, translator=None):
    verifier = Verifier("unused", "agriex-auth", "agriex", key_resolver=lambda _t: KEY.public_key())
    app = create_app(
        verifier,
        answerer=StandInAnswerer(),
        retriever=retriever,
        speech=speech or FakeSpeech(),
        translator=translator or FakeTranslator(),
        reindex=False,
    )
    return TestClient(app)


def ask(c, audio=b"\x00" * 1000, ctype="audio/m4a", language="hi"):
    return c.post(
        "/voice/ask",
        headers=AUTH,
        files={"audio": ("q.m4a", audio, ctype)},
        data={"crop": "testcrop", "language": language},
    )


def test_hindi_voice_question_is_transcribed_translated_answered_and_translated_back(retriever):
    with client(retriever) as c:
        r = ask(c)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["transcript"] == HINDI
    assert body["question_en"].startswith("purple rings")
    assert not body["escalate_to_expert"] and body["sources"]
    assert (
        body["answer"].startswith("[hi] ")
        and body["language"] == "hi"
        and body["translated"] is True
    )


def test_stand_in_speech_returns_503_not_a_fake_answer(retriever):
    with client(retriever, speech=StandInSpeechToText()) as c:
        r = ask(c)
    assert r.status_code == 503 and r.json()["detail"] == "speech_to_text_not_configured"


def test_rejects_bad_uploads(retriever):
    with client(retriever) as c:
        assert ask(c, audio=b"x" * 2_000_001).status_code == 413
        assert ask(c, ctype="video/mp4").status_code == 415
        assert ask(c, language="fr").status_code == 422
        assert ask(c, audio=b"").status_code == 422
        assert (
            c.post(
                "/voice/ask",
                files={"audio": ("q.m4a", b"x", "audio/m4a")},
                data={"crop": "testcrop"},
            ).status_code
            == 401
        )


def test_translation_failure_degrades_to_untranslated_and_says_so(retriever):
    with client(retriever, translator=FakeTranslator(fail=True)) as c:
        r = c.post(
            "/advice", headers=AUTH, json={"crop": "testcrop", "question": HINDI, "locale": "hi"}
        )
    body = r.json()
    assert r.status_code == 200 and body["translated"] is False
    # Untranslated Hindi can't match the English guide, so it escalates rather than guessing.
    assert body["escalate_to_expert"] is True


def test_text_advice_in_hindi_uses_the_translation_path(retriever):
    with client(retriever) as c:
        body = c.post(
            "/advice", headers=AUTH, json={"crop": "testcrop", "question": HINDI, "locale": "hi"}
        ).json()
    assert body["question_en"].startswith("purple rings") and not body["escalate_to_expert"]
