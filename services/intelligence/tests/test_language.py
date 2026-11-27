import base64
import json
import subprocess

import httpx
import pytest
from agriex_intelligence.language import (
    Bhashini,
    GroqWhisperSpeechToText,
    SpeechNotConfigured,
    StandInSpeechToText,
    to_flac_16k,
)

pytestmark = pytest.mark.anyio

CONFIG = {
    "pipelineInferenceAPIEndPoint": {
        "callbackUrl": "https://dhruva.fake/services/inference/pipeline",
        "inferenceApiKey": {"name": "Authorization", "value": "inference-key"},
    },
    "pipelineResponseConfig": [
        {
            "taskType": "asr",
            "config": [
                {"serviceId": "asr-hi", "language": {"sourceLanguage": "hi"}},
                {"serviceId": "asr-or", "language": {"sourceLanguage": "or"}},
            ],
        },
        {
            "taskType": "translation",
            "config": [
                {
                    "serviceId": "nmt-hi-en",
                    "language": {"sourceLanguage": "hi", "targetLanguage": "en"},
                }
            ],
        },
    ],
}


@pytest.fixture(scope="module")
def m4a(tmp_path_factory) -> bytes:
    """A real 20 s AAC/M4A clip, index at the end like phone recordings — generated, not hand-made."""
    path = tmp_path_factory.mktemp("audio") / "q.m4a"
    subprocess.run(
        ["ffmpeg", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=20", "-c:a", "aac", str(path)],
        check=True,
    )  # fmt: skip
    return path.read_bytes()


def bhashini(seen):
    def handler(req: httpx.Request) -> httpx.Response:
        seen.append(req)
        if "getModelsPipeline" in str(req.url):
            return httpx.Response(200, json=CONFIG)
        body = json.loads(req.content)
        task = body["pipelineTasks"][0]["taskType"]
        out = (
            {"source": "धान में कीड़े"}
            if task == "asr"
            else {"source": "x", "target": "insects in paddy"}
        )
        return httpx.Response(200, json={"pipelineResponse": [{"taskType": task, "output": [out]}]})

    return Bhashini("user-1", "ulca-key", httpx.AsyncClient(transport=httpx.MockTransport(handler)))


async def test_ffmpeg_converts_phone_audio_to_16k_flac(m4a):
    flac = await to_flac_16k(m4a)
    assert flac[:4] == b"fLaC"


async def test_bhashini_asr_picks_the_language_service_and_sends_flac(m4a):
    seen = []
    text = await bhashini(seen).transcribe(m4a, "audio/m4a", "hi")
    assert text == "धान में कीड़े"
    config_req, compute_req = seen
    assert (
        config_req.headers["userID"] == "user-1" and config_req.headers["ulcaApiKey"] == "ulca-key"
    )
    assert compute_req.headers["Authorization"] == "inference-key"
    task = json.loads(compute_req.content)["pipelineTasks"][0]
    assert task["config"] == {
        "language": {"sourceLanguage": "hi"},
        "serviceId": "asr-hi",
        "audioFormat": "flac",
        "samplingRate": 16000,
    }
    audio = json.loads(compute_req.content)["inputData"]["audio"][0]["audioContent"]
    assert base64.b64decode(audio)[:4] == b"fLaC"


async def test_bhashini_translation_reuses_cached_config():
    seen = []
    b = bhashini(seen)
    assert await b.translate("धान में कीड़े", "hi", "en") == "insects in paddy"
    assert await b.translate("धान", "hi", "en") == "insects in paddy"
    assert sum("getModelsPipeline" in str(r.url) for r in seen) == 1
    assert await b.translate("same", "en", "en") == "same"


async def test_bhashini_missing_language_pair_is_an_error():
    with pytest.raises(Exception, match="no translation service"):
        await bhashini([]).translate("x", "or", "en")


async def test_groq_whisper_sends_model_and_language(m4a):
    seen = []

    def handler(req):
        seen.append(req)
        return httpx.Response(200, json={"text": " धान में कीड़े "})

    stt = GroqWhisperSpeechToText("key", httpx.AsyncClient(transport=httpx.MockTransport(handler)))
    assert await stt.transcribe(m4a, "audio/m4a", "hi") == "धान में कीड़े"
    body = seen[0].content
    assert b'name="model"' in body and b"whisper-large-v3" in body and b'name="language"' in body


async def test_stand_in_reports_not_configured():
    with pytest.raises(SpeechNotConfigured):
        await StandInSpeechToText().transcribe(b"x", "audio/m4a", "hi")
