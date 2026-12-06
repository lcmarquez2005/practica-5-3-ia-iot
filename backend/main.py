"""Servicio auxiliar FastAPI para interpretación de voz con IA (Práctica 5.3).

No modifica las 21 APIs existentes ni accede a RDS. Expone únicamente:
- GET /voice/health
- POST /voice/interpret
"""

from __future__ import annotations

import asyncio
import os
import time
from collections import defaultdict, deque
from pathlib import Path

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from providers import (
    ProviderConfigError,
    ProviderExecutionError,
    ProviderQuotaError,
    get_provider,
)
from schemas import COMMAND_CATALOG, VoiceInterpretResponse

load_dotenv(Path(__file__).resolve().parent / ".env")

ALLOWED_MIME_TYPES: dict[str, str] = {
    "audio/webm": "audio.webm",
    "audio/ogg": "audio.ogg",
    "audio/mp4": "audio.mp4",
    "audio/mpeg": "audio.mp3",
    "audio/wav": "audio.wav",
    "audio/x-wav": "audio.wav",
}

MAX_AUDIO_BYTES = int(os.environ.get("MAX_AUDIO_BYTES", 2 * 1024 * 1024))
MAX_AUDIO_DURATION_S = float(os.environ.get("MAX_AUDIO_DURATION_S", 8))
AI_TIMEOUT_SECONDS = float(os.environ.get("AI_TIMEOUT_SECONDS", 15))
RATE_LIMIT_PER_MIN = int(os.environ.get("RATE_LIMIT_PER_MIN", 20))

_rate_buckets: dict[str, deque[float]] = defaultdict(deque)


def _get_allowed_origins() -> list[str]:
    raw = os.environ.get("ALLOWED_ORIGINS", "http://localhost:5176,http://127.0.0.1:5176")
    origins = [item.strip().rstrip("/") for item in raw.split(",") if item.strip()]
    return origins or ["http://localhost:5176"]


app = FastAPI(
    title="Servicio Auxiliar de Voz IA — IoT 5.3",
    description="Interpreta audio en español mediante Gemini o Groq y devuelve propuestas JSON validadas contra el catálogo real.",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_get_allowed_origins(),
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Voice-Token"],
)


def _verify_auth(
    authorization: str | None = Header(default=None),
    x_voice_token: str | None = Header(default=None),
) -> None:
    expected = os.environ.get("VOICE_SERVICE_TOKEN", "").strip()
    if not expected:
        return
    bearer = ""
    if authorization and authorization.lower().startswith("bearer "):
        bearer = authorization[7:].strip()
    provided = (x_voice_token or bearer).strip()
    if provided != expected:
        raise HTTPException(status_code=401, detail="Token de servicio de voz inválido o ausente.")


def _enforce_rate_limit(request: Request) -> None:
    client_ip = request.client.host if request.client else "unknown"
    now = time.monotonic()
    bucket = _rate_buckets[client_ip]
    while bucket and (now - bucket[0]) > 60.0:
        bucket.popleft()
    if len(bucket) >= RATE_LIMIT_PER_MIN:
        raise HTTPException(
            status_code=429,
            detail="Límite de peticiones por minuto alcanzado en el servicio auxiliar.",
        )
    bucket.append(now)


def _normalize_mime(content_type: str | None) -> str:
    if not content_type:
        return ""
    return content_type.split(";")[0].strip().lower()


@app.get("/voice/health", tags=["Diagnóstico"])
def voice_health() -> dict[str, object]:
    return {
        "status": "ok",
        "service": "voice-ai-auxiliary",
        "providers": {
            "gemini": bool(os.environ.get("GEMINI_API_KEY", "").strip()),
            "groq": bool(os.environ.get("GROQ_API_KEY", "").strip()),
        },
        "limits": {
            "max_audio_bytes": MAX_AUDIO_BYTES,
            "max_audio_duration_s": MAX_AUDIO_DURATION_S,
            "timeout_s": AI_TIMEOUT_SECONDS,
            "rate_limit_per_min": RATE_LIMIT_PER_MIN,
        },
    }


@app.post("/voice/interpret", response_model=VoiceInterpretResponse, tags=["Voz IA"])
async def interpret_voice(
    request: Request,
    provider: str = Form(default="gemini"),
    duration_s: float = Form(default=0.0),
    audio: UploadFile | None = File(default=None),
    text_input: str | None = Form(default=None),
    _: None = Depends(_verify_auth),
) -> VoiceInterpretResponse:
    _enforce_rate_limit(request)

    if duration_s < 0 or duration_s > MAX_AUDIO_DURATION_S + 0.5:
        raise HTTPException(
            status_code=400,
            detail=f"Duración de audio fuera de límite (máximo {MAX_AUDIO_DURATION_S} s).",
        )

    try:
        ai_provider = get_provider(provider)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ProviderConfigError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    start_ms = time.perf_counter()

    if audio is not None:
        mime = _normalize_mime(audio.content_type)
        if mime not in ALLOWED_MIME_TYPES:
            raise HTTPException(
                status_code=415,
                detail=f"MIME no permitido ({mime or 'desconocido'}). Permitidos: {', '.join(ALLOWED_MIME_TYPES.keys())}",
            )
        audio_bytes = await audio.read(MAX_AUDIO_BYTES + 1)
        if len(audio_bytes) == 0:
            raise HTTPException(status_code=400, detail="El archivo de audio está vacío.")
        if len(audio_bytes) > MAX_AUDIO_BYTES:
            raise HTTPException(
                status_code=413,
                detail=f"El audio excede el tamaño máximo permitido de {MAX_AUDIO_BYTES} bytes.",
            )
        safe_name = ALLOWED_MIME_TYPES[mime]
        coro = asyncio.to_thread(ai_provider.interpret_audio, audio_bytes, mime, safe_name)
    elif text_input and text_input.strip():
        clean_text = text_input.strip()[:250]
        coro = asyncio.to_thread(ai_provider.interpret_text, clean_text)
    else:
        raise HTTPException(
            status_code=400,
            detail="Debes enviar un archivo de audio o una entrada de texto de prueba.",
        )

    try:
        proposal = await asyncio.wait_for(coro, timeout=AI_TIMEOUT_SECONDS)
    except asyncio.TimeoutError as exc:
        raise HTTPException(
            status_code=504,
            detail=f"Timeout ({AI_TIMEOUT_SECONDS} s) esperando respuesta de {ai_provider.name}.",
        ) from exc
    except ProviderQuotaError as exc:
        raise HTTPException(status_code=429, detail=str(exc)) from exc
    except ProviderExecutionError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    latency_ms = int((time.perf_counter() - start_ms) * 1000)
    numeric_code = COMMAND_CATALOG.get(proposal.codigo) if proposal.valido and proposal.codigo else None

    return VoiceInterpretResponse(
        valido=proposal.valido,
        transcripcion=proposal.transcripcion,
        codigo=proposal.codigo,
        codigo_numerico=numeric_code,
        duracion_ms=proposal.duracion_ms,
        razon=proposal.razon,
        proveedor=ai_provider.name,  # type: ignore[arg-type]
        modelo=ai_provider.model,
        latencia_ms=latency_ms,
    )
