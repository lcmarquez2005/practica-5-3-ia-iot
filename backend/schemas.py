"""Esquemas Pydantic estrictos para el servicio auxiliar de voz IA (Práctica 5.3)."""

from __future__ import annotations

import re
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

# Catálogo real autorizado del vehículo 1 (sincronizado con GET /vehiculos/1/comandos)
COMMAND_CATALOG: dict[str, int] = {
    "AVANZAR": 1,
    "RETROCEDER": 2,
    "GIRAR_IZQUIERDA": 3,
    "GIRAR_DERECHA": 4,
    "SUBIR_BRAZO": 5,
    "BAJAR_BRAZO": 6,
    "ABRIR_PALA": 7,
    "CERRAR_PALA": 8,
    "DETENER": 9,
    "ENCENDER": 10,
    "TOGGLE_MUSIC": 11,
    "TOGGLE_LIGHT": 12,
}

MIN_DURATION_MS = 500
MAX_DURATION_MS = 1000

_UNSAFE_PATTERN = re.compile(
    r"(;|--|/\*|\*/|\b(SELECT|INSERT|UPDATE|DELETE|DROP|ALTER|EXEC|IMPORT)\b|<script|https?://|file://)",
    re.IGNORECASE,
)


class RawAIProposal(BaseModel):
    """Contrato estricto esperado directamente desde la respuesta JSON del modelo IA."""

    model_config = ConfigDict(extra="forbid")

    valido: bool
    transcripcion: str = Field(default="", max_length=300)
    codigo: str | None = Field(default=None, max_length=40)
    duracion_ms: int = Field(default=0)
    razon: str | None = Field(default=None, max_length=200)

    @field_validator("transcripcion", mode="before")
    @classmethod
    def normalize_transcription(cls, value: object) -> str:
        if value is None:
            return ""
        if not isinstance(value, str):
            raise ValueError("transcripcion debe ser texto")
        return value.strip()

    @field_validator("codigo", mode="before")
    @classmethod
    def normalize_codigo(cls, value: object) -> str | None:
        if value is None or value == "":
            return None
        if not isinstance(value, str):
            raise ValueError("codigo debe ser cadena o null")
        return value.strip().upper()

    @field_validator("duracion_ms", mode="before")
    @classmethod
    def validate_duracion_type(cls, value: object) -> int:
        if isinstance(value, bool) or not isinstance(value, int):
            raise ValueError("duracion_ms debe ser un entero")
        return value

    @model_validator(mode="after")
    def enforce_catalog_and_safety(self) -> "RawAIProposal":
        if _UNSAFE_PATTERN.search(self.transcripcion) or (
            self.codigo and _UNSAFE_PATTERN.search(self.codigo)
        ):
            self.valido = False
            self.codigo = None
            self.duracion_ms = 0
            self.razon = "Contenido rechazado por política de seguridad"
            return self

        if not self.valido:
            self.codigo = None
            self.duracion_ms = 0
            return self

        if not self.transcripcion:
            self.valido = False
            self.codigo = None
            self.duracion_ms = 0
            self.razon = "Transcripción vacía o silencio"
            return self

        if self.codigo not in COMMAND_CATALOG:
            self.valido = False
            self.codigo = None
            self.duracion_ms = 0
            self.razon = "Código fuera del catálogo autorizado"
            return self

        if not (MIN_DURATION_MS <= self.duracion_ms <= MAX_DURATION_MS):
            self.valido = False
            self.codigo = None
            self.duracion_ms = 0
            self.razon = f"Duración fuera de rango ({MIN_DURATION_MS}-{MAX_DURATION_MS} ms)"
            return self

        return self


class VoiceInterpretResponse(BaseModel):
    """Respuesta validada del endpoint POST /voice/interpret hacia el frontend."""

    model_config = ConfigDict(extra="forbid")

    valido: bool
    transcripcion: str
    codigo: str | None = None
    codigo_numerico: int | None = None
    duracion_ms: int
    razon: str | None = None
    proveedor: Literal["gemini", "groq"]
    modelo: str
    latencia_ms: int
