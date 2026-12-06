# Guía de Integración Futura con CONTROL (4.1)

Este documento describe cómo integrar el módulo de control por voz (`practica-5-3-ia-iot`) dentro de `CONTROL (4.1)` junto con joystick manual, visión artificial (`5.1`) y sensores móviles (`5.2`), sin duplicar contratos HTTP ni comprometer la seguridad física.

## 1. Selección Exclusiva de Fuente de Control
- En `CONTROL (4.1)`, solo **una fuente de control** puede estar activa a la vez: `MANUAL | VISION | SENSORES | VOZ_IA`.
- Al cambiar de fuente de control, el árbitro central debe:
  1. Emitir inmediatamente `POST /vehiculos/{id}/movimiento` con `codigo: 9` (`DETENER`) antes de habilitar la nueva fuente.
  2. Cancelar cualquier grabación activa (`audioManager.cancelRecording()`) y descartar propuestas pendientes (`controller.invalidateProposal()`).

## 2. Reutilización del Cliente REST sin Duplicar Contratos
`frontend/js/api-client.js` exporta `createControlVoiceAdapter({ vehicleId, sendCommandFn, fetchCatalogFn })`:

```js
import { createControlVoiceAdapter } from './api-client.js';

const voiceAdapter = createControlVoiceAdapter({
  vehicleId: 1,
  fetchCatalogFn: (id) => controlApi.getCommands(id),
  sendCommandFn: (id, codigo, origin) => controlApi.sendMovement(id, codigo, origin),
});
```

## 3. Requisitos Obligatorios Antes de Conectar Hardware Real
- **Watchdog en microcontrolador (ESP8266/ESP32):** si no se recibe latido o confirmación dentro de `duracion_ms` (500–1000 ms), el firmware debe forzar `DETENER` localmente.
- **Parada de emergencia física independiente:** botón hardware de corte de energía o señal de parada que no dependa de red, navegador ni IA.
- **Confirmación explícita:** mantener confirmación humana para comandos críticos de voz o limitar la operación a velocidad reducida.
