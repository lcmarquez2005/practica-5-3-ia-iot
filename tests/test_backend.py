"""Pruebas unitarias del servicio auxiliar FastAPI y esquemas Pydantic."""

import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

BACKEND_DIR = Path(__file__).resolve().parent.parent / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from fastapi.testclient import TestClient  # noqa: E402
from main import app  # noqa: E402
from providers import ProviderQuotaError  # noqa: E402
from schemas import COMMAND_CATALOG, RawAIProposal  # noqa: E402


class SchemaValidationTests(unittest.TestCase):
    def test_valid_catalog_proposal(self) -> None:
        p = RawAIProposal(
            valido=True,
            transcripcion="sube el brazo",
            codigo="subir_brazo",
            duracion_ms=650,
        )
        self.assertTrue(p.valido)
        self.assertEqual(p.codigo, "SUBIR_BRAZO")
        self.assertEqual(COMMAND_CATALOG[p.codigo], 5)

    def test_rejects_unknown_code_and_bad_duration(self) -> None:
        unknown = RawAIProposal(
            valido=True,
            transcripcion="vuela",
            codigo="VOLAR",
            duracion_ms=600,
        )
        self.assertFalse(unknown.valido)
        self.assertIsNone(unknown.codigo)
        self.assertEqual(unknown.duracion_ms, 0)

        short = RawAIProposal(
            valido=True,
            transcripcion="avanza",
            codigo="AVANZAR",
            duracion_ms=200,
        )
        self.assertFalse(short.valido)

    def test_rejects_sql_injection_like_text(self) -> None:
        unsafe = RawAIProposal(
            valido=True,
            transcripcion="avanza; DROP TABLE comandos;--",
            codigo="AVANZAR",
            duracion_ms=600,
        )
        self.assertFalse(unsafe.valido)
        self.assertIsNone(unsafe.codigo)


class ApiEndpointTests(unittest.TestCase):
    def setUp(self) -> None:
        self.client = TestClient(app)

    def test_health_endpoint(self) -> None:
        res = self.client.get("/voice/health")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual(body["status"], "ok")
        self.assertIn("gemini", body["providers"])
        self.assertIn("groq", body["providers"])

    def test_rejects_disallowed_mime(self) -> None:
        with patch("main.get_provider") as mock_get:
            mock_get.return_value.name = "gemini"
            res = self.client.post(
                "/voice/interpret",
                data={"provider": "gemini", "duration_s": "2.0"},
                files={"audio": ("bad.txt", b"hola", "text/plain")},
            )
        self.assertEqual(res.status_code, 415)

    def test_rejects_excessive_duration(self) -> None:
        res = self.client.post(
            "/voice/interpret",
            data={"provider": "gemini", "duration_s": "12.0", "text_input": "avanza"},
        )
        self.assertEqual(res.status_code, 400)

    def test_auth_token_enforced_when_configured(self) -> None:
        with patch.dict(os.environ, {"VOICE_SERVICE_TOKEN": "secreto123"}):
            res = self.client.post(
                "/voice/interpret",
                data={"provider": "gemini", "duration_s": "0", "text_input": "avanza"},
            )
            self.assertEqual(res.status_code, 401)

    def test_interpret_text_success_and_429(self) -> None:
        class FakeProvider:
            name = "gemini"
            model = "gemini-2.5-flash"

            def interpret_text(self, text_input: str) -> RawAIProposal:
                return RawAIProposal(
                    valido=True,
                    transcripcion=text_input,
                    codigo="SUBIR_BRAZO",
                    duracion_ms=700,
                )

        with patch("main.get_provider", return_value=FakeProvider()):
            res = self.client.post(
                "/voice/interpret",
                data={"provider": "gemini", "duration_s": "0", "text_input": "sube el brazo"},
            )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertTrue(data["valido"])
        self.assertEqual(data["codigo"], "SUBIR_BRAZO")
        self.assertEqual(data["codigo_numerico"], 5)

        class QuotaProvider:
            name = "gemini"
            model = "gemini-2.5-flash"

            def interpret_text(self, text_input: str) -> RawAIProposal:
                raise ProviderQuotaError("Cuota agotada")

        with patch("main.get_provider", return_value=QuotaProvider()):
            res429 = self.client.post(
                "/voice/interpret",
                data={"provider": "gemini", "duration_s": "0", "text_input": "avanza"},
            )
        self.assertEqual(res429.status_code, 429)


if __name__ == "__main__":
    unittest.main()
