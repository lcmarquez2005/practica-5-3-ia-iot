/**
 * Configuración centralizada de la aplicación Voz IA IoT (Práctica 5.3).
 * No almacena claves de Gemini, Groq, AWS ni RDS.
 */

export const STORAGE_KEY = 'VOZ_IA_IOT_P5_3_SETTINGS_V1';

export const DEFAULT_COMMAND_CATALOG = Object.freeze([
  { id_comando: 1, nombre: 'AVANZAR', codigo: 1, descripcion: 'Mover el vehículo hacia adelante', activo: true },
  { id_comando: 2, nombre: 'RETROCEDER', codigo: 2, descripcion: 'Mover el vehículo hacia atrás', activo: true },
  { id_comando: 3, nombre: 'GIRAR_IZQUIERDA', codigo: 3, descripcion: 'Giro de orugas hacia la izquierda', activo: true },
  { id_comando: 4, nombre: 'GIRAR_DERECHA', codigo: 4, descripcion: 'Giro de orugas hacia la derecha', activo: true },
  { id_comando: 5, nombre: 'SUBIR_BRAZO', codigo: 5, descripcion: 'Subir pala / brazo', activo: true },
  { id_comando: 6, nombre: 'BAJAR_BRAZO', codigo: 6, descripcion: 'Bajar pala / brazo', activo: true },
  { id_comando: 7, nombre: 'ABRIR_PALA', codigo: 7, descripcion: 'Rotar cabina derecha / abrir pala', activo: true },
  { id_comando: 8, nombre: 'CERRAR_PALA', codigo: 8, descripcion: 'Rotar cabina izquierda / cerrar pala', activo: true },
  { id_comando: 9, nombre: 'DETENER', codigo: 9, descripcion: 'Detener cualquier movimiento', activo: true },
  { id_comando: 11, nombre: 'ENCENDER', codigo: 10, descripcion: 'Encender el vehículo o sistema', activo: true },
  { id_comando: 12, nombre: 'TOGGLE_MUSIC', codigo: 11, descripcion: 'Alternar reproducción de música', activo: true },
  { id_comando: 13, nombre: 'TOGGLE_LIGHT', codigo: 12, descripcion: 'Alternar luces del vehículo', activo: true },
]);

export const AUDIO_LIMITS = Object.freeze({
  maxDurationMs: 8000,
  maxBytes: 2 * 1024 * 1024,
  preferredMimeTypes: [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
  ],
});

export const DEFAULT_NETWORK_CONFIG = Object.freeze({
  vehicleId: 1,
  originTag: 'VOZ_IA',
  requestTimeoutMs: 6500,
  aiTimeoutMs: 16000,
  wsReconnectBaseMs: 2000,
  wsReconnectMaxMs: 30000,
  wsReconnectMaxAttempts: 6,
  wsHeartbeatMs: 15000,
});

export function getDefaultApiBaseUrl() {
  if (typeof window === 'undefined') return 'https://54.82.137.170';
  const { hostname, protocol } = window.location;
  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    return '/api';
  }
  return protocol === 'https:' ? 'https://54.82.137.170' : '/api';
}

export function getDefaultVoiceBaseUrl() {
  if (typeof window === 'undefined') return 'https://54.82.137.170';
  const { hostname, protocol } = window.location;
  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    return '/voice-api';
  }
  return protocol === 'https:' ? 'https://54.82.137.170' : '/voice-api';
}

export function getDefaultWsBaseUrl() {
  return 'wss://54.82.137.170';
}

export function validateNetworkSettings(
  input = {},
  pageProtocol = typeof window !== 'undefined' ? window.location.protocol : 'https:',
) {
  const vehicleId = Number(input.vehicleId ?? DEFAULT_NETWORK_CONFIG.vehicleId);
  if (!Number.isInteger(vehicleId) || vehicleId < 1) {
    throw new Error('El ID de vehículo debe ser un entero positivo (>= 1).');
  }

  const normalizeHttp = (raw, fallback, label) => {
    const val = String(raw ?? fallback).trim().replace(/\/+$/, '');
    if (!val) throw new Error(`${label} no puede estar vacío.`);
    if (!val.startsWith('/')) {
      const parsed = new URL(val);
      if (pageProtocol === 'https:' && parsed.protocol !== 'https:') {
        throw new Error(`Seguridad (Mixed Content): ${label} debe usar https://.`);
      }
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        throw new Error(`${label} debe usar https://, http:// o ruta relativa.`);
      }
    }
    return val;
  };

  const apiBaseUrl = normalizeHttp(input.apiBaseUrl, getDefaultApiBaseUrl(), 'API REST');
  const voiceBaseUrl = normalizeHttp(input.voiceBaseUrl, getDefaultVoiceBaseUrl(), 'Servicio Auxiliar IA');

  const wsBaseUrl = String(input.wsBaseUrl ?? getDefaultWsBaseUrl()).trim().replace(/\/+$/, '');
  const parsedWs = new URL(wsBaseUrl);
  if (pageProtocol === 'https:' && parsedWs.protocol !== 'wss:') {
    throw new Error('Seguridad (Mixed Content): WebSocket debe usar wss:// en páginas HTTPS.');
  }
  if (parsedWs.protocol !== 'wss:' && parsedWs.protocol !== 'ws:') {
    throw new Error('La URL de WebSocket debe usar wss:// o ws://.');
  }

  return {
    vehicleId,
    apiBaseUrl,
    voiceBaseUrl,
    wsBaseUrl,
    voiceToken: String(input.voiceToken || '').trim(),
  };
}

export function loadPersistedSettings() {
  const defaults = {
    vehicleId: DEFAULT_NETWORK_CONFIG.vehicleId,
    apiBaseUrl: getDefaultApiBaseUrl(),
    voiceBaseUrl: getDefaultVoiceBaseUrl(),
    wsBaseUrl: getDefaultWsBaseUrl(),
    voiceToken: '',
  };
  if (typeof window === 'undefined' || !window.localStorage) return defaults;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return validateNetworkSettings({ ...defaults, ...parsed });
  } catch {
    return defaults;
  }
}

export function savePersistedSettings(settings) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const { voiceToken, ...safeToPersist } = settings;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(safeToPersist));
  } catch {
    // Ignorar errores de cuota de almacenamiento.
  }
}
