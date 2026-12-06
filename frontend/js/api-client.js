/**
 * Cliente REST modular para las 21 APIs FastAPI en AWS EC2.
 * Incluye adaptador reutilizable para la futura integración con CONTROL (4.1).
 */

import { DEFAULT_NETWORK_CONFIG } from './config.js';

export class ApiClient {
  constructor({
    apiBaseUrl,
    vehicleId = DEFAULT_NETWORK_CONFIG.vehicleId,
    originTag = DEFAULT_NETWORK_CONFIG.originTag,
    timeoutMs = DEFAULT_NETWORK_CONFIG.requestTimeoutMs,
  }) {
    this.apiBaseUrl = String(apiBaseUrl || '').replace(/\/+$/, '');
    this.vehicleId = Number(vehicleId);
    this.originTag = originTag;
    this.timeoutMs = timeoutMs;
  }

  updateSettings({ apiBaseUrl, vehicleId, originTag }) {
    if (apiBaseUrl !== undefined) this.apiBaseUrl = String(apiBaseUrl).replace(/\/+$/, '');
    if (vehicleId !== undefined) this.vehicleId = Number(vehicleId);
    if (originTag !== undefined) this.originTag = originTag;
  }

  async _request(path, { method = 'GET', body = null, timeoutMs = this.timeoutMs } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const headers = { Accept: 'application/json' };
    if (body !== null) headers['Content-Type'] = 'application/json';
    const url = `${this.apiBaseUrl}${path}`;

    try {
      const response = await fetch(url, {
        method,
        headers,
        body: body !== null ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });

      const text = await response.text();
      let data = null;
      if (text) {
        try {
          data = JSON.parse(text);
        } catch {
          return { ok: false, status: response.status, error: 'Respuesta JSON inválida de API AWS', data: null };
        }
      }

      if (!response.ok) {
        const detail = data?.detail || data?.message || `HTTP ${response.status}`;
        return {
          ok: false,
          status: response.status,
          error: typeof detail === 'string' ? detail : JSON.stringify(detail),
          data,
        };
      }

      return { ok: true, status: response.status, data, error: null };
    } catch (err) {
      const isAbort = err?.name === 'AbortError';
      return {
        ok: false,
        status: 0,
        error: isAbort
          ? `Timeout (${timeoutMs} ms) en ${url}; abortar no garantiza cancelación en servidor`
          : `${err?.name || 'Error'}: ${err?.message || 'Error de red'}`,
        data: null,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async checkHealth() {
    return this._request('/status', { method: 'GET', timeoutMs: 4500 });
  }

  async fetchVehicle(vehicleId = this.vehicleId) {
    return this._request(`/vehiculos/${vehicleId}`, { method: 'GET' });
  }

  async fetchCatalog(vehicleId = this.vehicleId) {
    return this._request(`/vehiculos/${vehicleId}/comandos`, { method: 'GET' });
  }

  async sendMovement({ codigo, vehicleId = this.vehicleId, origin = this.originTag }) {
    if (!Number.isInteger(Number(codigo))) {
      return { ok: false, status: 0, error: 'Código numérico inválido', data: null };
    }
    return this._request(`/vehiculos/${vehicleId}/movimiento`, {
      method: 'POST',
      body: {
        codigo: Number(codigo),
        origen: String(origin || this.originTag),
      },
    });
  }
}

/**
 * Adaptador reutilizable para integrar el módulo de voz IA dentro de CONTROL (4.1)
 * sin duplicar rutas REST ni lógica de autenticación.
 */
export function createControlVoiceAdapter({ vehicleId, sendCommandFn, fetchCatalogFn }) {
  if (typeof sendCommandFn !== 'function') {
    throw new Error('createControlVoiceAdapter requiere sendCommandFn.');
  }
  return {
    async fetchCatalog() {
      return typeof fetchCatalogFn === 'function' ? fetchCatalogFn(vehicleId) : [];
    },
    async dispatchCommand(cmd, { origin = 'CONTROL_VOZ_IA' } = {}) {
      return sendCommandFn(vehicleId, cmd.codigo_numerico, origin);
    },
  };
}
