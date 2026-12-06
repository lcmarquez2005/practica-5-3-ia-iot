# Práctica 5.3 — IA para IoT (Control por Voz en Lenguaje Natural)

Aplicación web independiente, modular y responsiva que captura voz en español, la interpreta mediante **Gemini** (multimodal directo) o **Groq** (Whisper + Chat JSON) a través de un servicio auxiliar **FastAPI**, valida estrictamente cada propuesta contra el catálogo real de AWS EC2 y ejecuta comandos tras confirmación explícita vía **REST** y **WebSocket seguro (`WSS`)**, manteniendo desconectado el hardware físico.

**Autor:** Luis Carlos Márquez Strociak · TecNM Campus Pachuca · 2026

---

## Arquitectura

```text
Usuario (Micrófono / Texto respaldo)
  └─▶ frontend/js/audio-manager.js (getUserMedia, MediaRecorder <= 8s, <= 2MB, onda)
        └─▶ frontend/js/ai-client.js (Fetch FormData HTTPS)
              └─▶ backend/main.py (FastAPI /voice/interpret + auth + rate limit)
                    └─▶ backend/providers.py (GeminiVoiceProvider / GroqVoiceProvider)
                          └─▶ backend/schemas.py (Pydantic estricto + catálogo real)
                                └─▶ frontend/js/command-controller.js (Confirmación explícita + STOP directo)
                                      ├─▶ frontend/js/api-client.js (POST /vehiculos/1/movimiento)
                                      └─▶ frontend/js/ws-client.js (WSS /ws/1)
```

## Tabla de Frases en Español y Códigos Reales (`vehiculo = 1`)

| Frase de ejemplo en español | Código real | Número |
| :--- | :--- | :---: |
| "avanza", "ve hacia adelante" | `AVANZAR` | `1` |
| "retrocede", "reversa" | `RETROCEDER` | `2` |
| "gira a la izquierda" | `GIRAR_IZQUIERDA` | `3` |
| "gira a la derecha" | `GIRAR_DERECHA` | `4` |
| "sube el brazo", "levanta la pala" | `SUBIR_BRAZO` | `5` |
| "baja el brazo", "baja la pala" | `BAJAR_BRAZO` | `6` |
| "abre la pala" | `ABRIR_PALA` | `7` |
| "cierra la pala" | `CERRAR_PALA` | `8` |
| "detente", "para", "alto" | `DETENER` | `9` |
| "enciende", "arranca" | `ENCENDER` | `10` |
| "pon música", "quita la música" | `TOGGLE_MUSIC` | `11` |
| "enciende las luces", "apaga las luces" | `TOGGLE_LIGHT` | `12` |

## Ejecución Local y Pruebas

### 1. Servicio auxiliar FastAPI (`backend/`)
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
cp .env.example .env   # Configura tu GEMINI_API_KEY (o GROQ_API_KEY)
uvicorn main:app --host 127.0.0.1 --port 8001
```

### 2. Frontend local con proxy
```bash
pnpm dev
# Abre http://localhost:5176
```

### 3. Pruebas unitarias
```bash
# Backend (Pydantic, catálogo, rechazos y endpoint /voice/interpret)
backend/.venv/bin/python -m unittest discover -s tests

# Frontend (máquina de estados, validación, STOP prioritario, config)
pnpm test
```

Ver guía completa de despliegue en EC2 y GitHub Pages en [PASOS_IMPLEMENTACION.md](./PASOS_IMPLEMENTACION.md).
