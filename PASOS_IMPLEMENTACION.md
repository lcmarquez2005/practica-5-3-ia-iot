# Práctica 5.3 — IA para IoT: Guía Paso a Paso de Implementación y Despliegue

**Autor:** Luis Carlos Márquez Strociak · TecNM Campus Pachuca · 2026  
**Proyecto independiente:** `practica-5-3-ia-iot` (sin modificar `CONTROL 4.1`, `5.1`, `5.2`, las 21 APIs existentes ni RDS; hardware físico desconectado).

---

## 1. Contratos Reales Reconocidos del Backend (`websocket_iot`)

Estos datos provienen directamente del código fuente en `websocket_iot/app/main.py` y `websocket_iot/app/models/schemas.py`:

- **API Base HTTPS (EC2):** `https://54.82.137.170`
- **WebSocket WSS (EC2):** `wss://54.82.137.170/ws/{id_vehiculo}` (vehículo de prueba: `id_vehiculo = 1`)
- **Swagger / OpenAPI:** `https://54.82.137.170/docs`
- **Diagnóstico API:** `GET /status` (o `GET /estado`)
- **Diagnóstico RDS:** No existe endpoint dedicado de diagnóstico directo de BD; el indicador RDS se muestra como `Sin verificar` (o inferido si `/vehiculos/1` responde con datos de RDS).
- **Consulta de vehículo y catálogo real:**
  - `GET /vehiculos/{id_vehiculo}`
  - `GET /vehiculos/{id_vehiculo}/comandos`
  - `GET /vehiculos/{id_vehiculo}/estado`
- **Envío de comando individual (escritura):**
  - **Método y ruta:** `POST /vehiculos/{id_vehiculo}/movimiento`
  - **JSON de solicitud (`MovimientoRequest`):**
    ```json
    {
      "codigo": 5,
      "origen": "VOZ_IA"
    }
    ```
  - **JSON de respuesta (`MovimientoIndividualResponse`, HTTP 200):**
    ```json
    {
      "mensaje": "Movimiento individual ejecutado y registrado correctamente",
      "id_vehiculo": 1,
      "vehiculo": "Excavadora",
      "id_comando": 5,
      "comando": "SUBIR_BRAZO",
      "codigo": 5,
      "origen": "VOZ_IA",
      "conectado": false,
      "fecha_actualizacion": "2026-12-05T..."
    }
    ```
  - **Evento WebSocket emitido por EC2 (`MOVIMIENTO_INDIVIDUAL`):**
    ```json
    {
      "evento": "MOVIMIENTO_INDIVIDUAL",
      "id_vehiculo": 1,
      "vehiculo": "Excavadora",
      "id_comando": 5,
      "comando": "SUBIR_BRAZO",
      "codigo": 5,
      "origen": "VOZ_IA",
      "conectado": false,
      "timestamp": "2026-12-05T..."
    }
    ```
  - **Autenticación:** Opcional para vehículos en estado `EXHIBICION` / `DISPONIBLE`; `Authorization: Bearer <JWT>` o `?guest_token=<token>` para unidades privadas (anti-IDOR).

### Catálogo Real de Comandos (`id_vehiculo = 1`)

| Código | Nombre | Descripción |
| :---: | :--- | :--- |
| `1` | `AVANZAR` | Mover el vehículo hacia adelante |
| `2` | `RETROCEDER` | Mover el vehículo hacia atrás |
| `3` | `GIRAR_IZQUIERDA` | Giro de orugas hacia la izquierda |
| `4` | `GIRAR_DERECHA` | Giro de orugas hacia la derecha |
| `5` | `SUBIR_BRAZO` | Subir pala / brazo |
| `6` | `BAJAR_BRAZO` | Bajar pala / brazo |
| `7` | `ABRIR_PALA` | Rotar cabina derecha / abrir pala |
| `8` | `CERRAR_PALA` | Rotar cabina izquierda / cerrar pala |
| `9` | `DETENER` | Detener cualquier movimiento (prioritario sin IA) |
| `10` | `ENCENDER` | Encender el vehículo o sistema |
| `11` | `TOGGLE_MUSIC` | Alternar reproducción de música |
| `12` | `TOGGLE_LIGHT` | Alternar luces del vehículo |

---

## 2. Serie de Pasos para Completar y Desplegar la Práctica

### Fase A — Preparación Local (Ya automatizada en este proyecto)
1. **Estructura modular creada en `practica-5-3-ia-iot/`:**
   - `frontend/`: `index.html`, `favicon.svg`, `css/styles.css`, `js/{app,audio-manager,ai-client,command-controller,api-client,ws-client,config,ui}.js`.
   - `backend/`: `main.py`, `providers.py`, `schemas.py`, `requirements.txt`, `.env.example`.
   - `tests/`: pruebas unitarias Python (`test_backend.py`) y Node (`voice.test.js`).
   - `dev-server.mjs` y `package.json` para desarrollo local con proxy `/api` → EC2 y `/voice-api` → servicio auxiliar local (`127.0.0.1:8001`).
2. **Pruebas unitarias locales:**
   - Backend: `.venv/bin/python -m unittest discover -s tests`
   - Frontend: `pnpm test`

### Fase B — Obtener Clave Gratuita de IA (Sin facturación)
1. **Opción A — Gemini (AI Studio):**
   - Entra a `https://aistudio.google.com/apikey` con tu cuenta Google.
   - Crea una API Key en un proyecto **sin facturación habilitada** (Free Tier).
   - Verifica en `https://ai.google.dev/gemini-api/docs/audio` un modelo con entrada de audio y salida JSON gratuita (ej. `gemini-2.5-flash`).
2. **Opción B — Groq (Free Plan):**
   - Entra a `https://console.groq.com/keys` y crea una API Key en **Free Plan** (no Developer).
   - Confirma en `https://console.groq.com/docs/models` el modelo STT (`whisper-large-v3-turbo`) y un modelo de chat compatible con `response_format={"type":"json_object"}` (ej. `llama-3.3-70b-versatile` o `llama-3.1-8b-instant`).

### Fase C — Desplegar Servicio Auxiliar FastAPI en AWS EC2
1. Sube la carpeta `practica-5-3-ia-iot/backend/` a tu instancia EC2 (sin tocar `websocket_iot`).
2. Crea entorno virtual e instala dependencias en EC2:
   ```bash
   cd backend
   python3 -m venv .venv
   source .venv/bin/activate   # En Windows EC2: .venv\Scripts\activate
   python -m pip install -r requirements.txt
   ```
3. Copia `.env.example` a `.env` y configura tus claves reales + token compartido (`VOICE_SERVICE_TOKEN`) + `ALLOWED_ORIGINS` con tu URL de GitHub Pages:
   ```env
   GEMINI_API_KEY=...
   GEMINI_MODEL=gemini-2.5-flash
   GROQ_API_KEY=...
   GROQ_STT_MODEL=whisper-large-v3-turbo
   GROQ_CHAT_MODEL=llama-3.3-70b-versatile
   VOICE_SERVICE_TOKEN=tu_token_aleatorio_aqui
   ALLOWED_ORIGINS=https://TU_USUARIO.github.io,http://localhost:5176
   ```
4. Ejecuta el servicio auxiliar en loopback (puerto `8001`):
   ```bash
   uvicorn main:app --host 127.0.0.1 --port 8001
   ```
5. Prueba `http://127.0.0.1:8001/docs` localmente o mediante túnel, y expón la ruta `/voice/` por **HTTPS** en tu proxy inverso existente (Nginx/IIS/Caddy) sin abrir el puerto `8001` en el Security Group.

### Fase D — Publicar Frontend en GitHub Pages
1. Crea un repositorio nuevo en GitHub llamado `practica-5-3-ia-iot`.
2. Conecta el remoto y haz push de la rama `main`:
   ```bash
   git remote add origin https://github.com/TU_USUARIO/practica-5-3-ia-iot.git
   git push -u origin main
   ```
3. En GitHub: **Settings → Pages → Source: GitHub Actions** (el workflow `.github/workflows/deploy-pages.yml` publica únicamente `./frontend` en HTTPS).
4. Abre la URL pública HTTPS en escritorio y teléfono.

### Fase E — Pruebas Obligatorias con Postman y Hardware Desconectado
1. **Postman WebSocket:** Abre **New → WebSocket**, conecta a `wss://54.82.137.170/ws/1` y verifica el mensaje `ESTADO_INICIAL`.
2. **Prueba A (Micrófono real):** Permite micrófono, graba en español (máx. 8 s), verifica transcripción y latencia.
3. **Prueba B (Catálogo completo):** Prueba frases para los 12 comandos (`AVANZAR`, `RETROCEDER`, `GIRAR_IZQUIERDA`, `GIRAR_DERECHA`, `SUBIR_BRAZO`, `BAJAR_BRAZO`, `ABRIR_PALA`, `CERRAR_PALA`, `DETENER`, `ENCENDER`, `TOGGLE_MUSIC`, `TOGGLE_LIGHT`), confirma cada propuesta y valida `POST /vehiculos/1/movimiento` + evento en Postman WSS.
4. **Prueba C (Rechazos):** Silencio, negación ("no avances"), ambigüedad ("muévete"), orden múltiple ("avanza y sube el brazo") y comando inexistente ("salta"); ninguno debe habilitar Confirmar ni enviar HTTP.
5. **Prueba D (Fallos):** Simula `429`, timeout, JSON inválido, desconexión WSS y fallo REST; verifica desarme automático y botón **DETENER** directo sin IA.
6. **Prueba E (Móvil / Permiso denegado):** Prueba en teléfono por HTTPS y con permiso de micrófono denegado usando el modo texto de respaldo.

### Fase F — Entrega en Plataforma
Entrega **únicamente**:
1. URL del repositorio GitHub (`practica-5-3-ia-iot`).
2. URL pública HTTPS de GitHub Pages.
3. Conclusiones técnicas (precisión, latencia, cuotas gratuitas, seguridad, limitaciones e integración futura con `CONTROL 4.1`).
