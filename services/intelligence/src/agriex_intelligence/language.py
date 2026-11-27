"""
Speech-to-text and translation behind small interfaces, so providers can be
swapped: stand-ins now, Bhashini (Govt of India, free) once registered.

Speaking answers aloud happens on the phone (its built-in text-to-speech): free,
works offline and downloads no audio over slow connections.
"""

import asyncio
import base64
import tempfile
import time
from typing import Protocol

import httpx

# Languages the apps offer, as ISO 639-1 codes (what Bhashini and Whisper use).
SUPPORTED_LANGUAGES = ("en", "hi", "or")
MAX_AUDIO_BYTES = 2_000_000  # ~1 minute of compressed speech; a question, not a recording
AUDIO_TYPES = (
    "audio/m4a",
    "audio/mp4",
    "audio/x-m4a",
    "audio/aac",
    "audio/mpeg",
    "audio/webm",
    "audio/ogg",
    "audio/wav",
    "audio/x-wav",
    "audio/flac",
)


class SpeechNotConfigured(RuntimeError):
    """Voice input was attempted but no speech-to-text provider is set up."""


class LanguageServiceError(RuntimeError):
    """The provider failed (outage, rate limit, bad audio)."""


class SpeechToText(Protocol):
    name: str

    async def transcribe(self, audio: bytes, content_type: str, language: str) -> str: ...


class Translator(Protocol):
    name: str

    async def translate(self, text: str, source: str, target: str) -> str: ...


class StandInSpeechToText:
    """Reports clearly that voice input needs a provider, instead of pretending."""

    name = "stand-in"

    async def transcribe(self, audio: bytes, content_type: str, language: str) -> str:
        raise SpeechNotConfigured(
            "speech-to-text is not configured; set SPEECH_PROVIDER (bhashini or groq-whisper)"
        )


class StandInTranslator:
    """Identity: text passes through untranslated (so non-English questions may not match English guides)."""

    name = "stand-in"

    async def translate(self, text: str, source: str, target: str) -> str:
        return text


class GroqWhisperSpeechToText:
    """Whisper on Groq's free tier (same key as the LLM; inputs not retained per Groq's terms)."""

    name = "groq-whisper"
    URL = "https://api.groq.com/openai/v1/audio/transcriptions"

    def __init__(
        self,
        api_key: str | None,
        http: httpx.AsyncClient | None = None,
        model: str = "whisper-large-v3",
    ):
        if not api_key:
            raise ValueError("GROQ_API_KEY is required for groq-whisper")
        self.api_key, self.model = api_key, model
        self.http = http or httpx.AsyncClient(timeout=60)

    async def transcribe(self, audio: bytes, content_type: str, language: str) -> str:
        ext = {
            "audio/webm": "webm",
            "audio/ogg": "ogg",
            "audio/wav": "wav",
            "audio/x-wav": "wav",
            "audio/mpeg": "mp3",
            "audio/flac": "flac",
        }.get(content_type, "m4a")
        try:
            r = await self.http.post(
                self.URL,
                headers={"authorization": f"Bearer {self.api_key}"},
                files={"file": (f"question.{ext}", audio, content_type)},
                data={
                    "model": self.model,
                    "language": language,
                    "response_format": "json",
                    "temperature": "0",
                },
            )
            r.raise_for_status()
            return r.json()["text"].strip()
        except (httpx.HTTPError, KeyError) as e:
            raise LanguageServiceError(f"groq-whisper failed: {e}") from e


async def to_flac_16k(audio: bytes) -> bytes:
    """Phones record AAC/M4A; Bhashini's ASR takes 16 kHz mono audio. Needs ffmpeg on the host."""
    # Input via a temp file, not stdin: M4A often keeps its index at the end, which a
    # non-seekable pipe can't reach for longer recordings.
    with tempfile.NamedTemporaryFile(suffix=".audio") as f:
        f.write(audio)
        f.flush()
        proc = await asyncio.create_subprocess_exec(
            "ffmpeg", "-hide_banner", "-loglevel", "error", "-i", f.name, "-ac", "1", "-ar", "16000", "-f", "flac", "pipe:1",
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
        )  # fmt: skip
        out, err = await proc.communicate()
    if proc.returncode != 0 or not out:
        raise LanguageServiceError(f"could not decode audio: {err.decode(errors='replace')[:200]}")
    return out


class Bhashini:
    """
    Bhashini ULCA pipeline API: one config call (cached) returns the inference
    endpoint, its key and per-language service ids; compute calls do the work.

    Written from Bhashini's public docs and a working community client; NOT yet
    verified against the live service (needs registration at bhashini.gov.in).
    """

    name = "bhashini"
    CONFIG_URL = "https://meity-auth.ulcacontrib.org/ulca/apis/v0/model/getModelsPipeline"
    PIPELINE_ID = "64392f96daac500b55c543cd"  # MeitY's public ASR+NMT+TTS pipeline
    CONFIG_TTL_S = 3600

    def __init__(
        self, user_id: str | None, api_key: str | None, http: httpx.AsyncClient | None = None
    ):
        if not (user_id and api_key):
            raise ValueError(
                "BHASHINI_USER_ID and BHASHINI_API_KEY are required (free registration at bhashini.gov.in)"
            )
        self.user_id, self.api_key = user_id, api_key
        self.http = http or httpx.AsyncClient(timeout=60)
        self._config: tuple[float, dict] | None = None

    async def _pipeline(self, task: str, language: dict) -> tuple[str, dict, str]:
        """(callback url, auth header, serviceId) for a task and language pair."""
        if not self._config or time.monotonic() - self._config[0] > self.CONFIG_TTL_S:
            r = await self.http.post(
                self.CONFIG_URL,
                headers={"userID": self.user_id, "ulcaApiKey": self.api_key},
                json={
                    "pipelineTasks": [{"taskType": "asr"}, {"taskType": "translation"}],
                    "pipelineRequestConfig": {"pipelineId": self.PIPELINE_ID},
                },
            )
            r.raise_for_status()
            self._config = (time.monotonic(), r.json())
        cfg = self._config[1]
        endpoint = cfg["pipelineInferenceAPIEndPoint"]
        header = {endpoint["inferenceApiKey"]["name"]: endpoint["inferenceApiKey"]["value"]}
        for task_cfg in cfg["pipelineResponseConfig"]:
            if task_cfg["taskType"] != task:
                continue
            for c in task_cfg["config"]:
                if all(c["language"].get(k) == v for k, v in language.items()):
                    return endpoint["callbackUrl"], header, c["serviceId"]
        raise LanguageServiceError(f"bhashini has no {task} service for {language}")

    async def _compute(
        self, task: str, language: dict, extra_config: dict, input_data: dict
    ) -> dict:
        try:
            url, header, service_id = await self._pipeline(task, language)
            r = await self.http.post(
                url,
                headers=header,
                json={
                    "pipelineTasks": [
                        {
                            "taskType": task,
                            "config": {
                                "language": language,
                                "serviceId": service_id,
                                **extra_config,
                            },
                        }
                    ],
                    "inputData": input_data,
                },
            )
            r.raise_for_status()
            return r.json()["pipelineResponse"][0]["output"][0]
        except (httpx.HTTPError, KeyError, IndexError) as e:
            raise LanguageServiceError(f"bhashini {task} failed: {e}") from e

    async def transcribe(self, audio: bytes, content_type: str, language: str) -> str:
        flac = await to_flac_16k(audio)
        out = await self._compute(
            "asr",
            {"sourceLanguage": language},
            {"audioFormat": "flac", "samplingRate": 16000},
            {"audio": [{"audioContent": base64.b64encode(flac).decode()}]},
        )
        return out["source"].strip()

    async def translate(self, text: str, source: str, target: str) -> str:
        if source == target:
            return text
        out = await self._compute(
            "translation",
            {"sourceLanguage": source, "targetLanguage": target},
            {},
            {"input": [{"source": text}]},
        )
        return out["target"].strip()


def build_speech(provider: str, settings) -> SpeechToText:
    if provider == "groq-whisper":
        return GroqWhisperSpeechToText(settings.groq_api_key)
    if provider == "bhashini":
        return Bhashini(settings.bhashini_user_id, settings.bhashini_api_key)
    return StandInSpeechToText()


def build_translator(provider: str, settings) -> Translator:
    if provider == "bhashini":
        return Bhashini(settings.bhashini_user_id, settings.bhashini_api_key)
    return StandInTranslator()
