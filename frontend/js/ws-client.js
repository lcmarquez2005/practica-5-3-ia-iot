/**
 * Cliente WebSocket seguro (WSS) con reconexión limitada y filtrado por vehículo.
 */

import { DEFAULT_NETWORK_CONFIG } from './config.js';

export class WsClient {
  constructor({
    wsBaseUrl,
    vehicleId = DEFAULT_NETWORK_CONFIG.vehicleId,
    onStatusChange = null,
    onEvent = null,
    onDisconnectError = null,
    onLog = null,
  }) {
    this.wsBaseUrl = String(wsBaseUrl || '').replace(/\/+$/, '');
    this.vehicleId = Number(vehicleId);
    this.onStatusChange = onStatusChange;
    this.onEvent = onEvent;
    this.onDisconnectError = onDisconnectError;
    this.onLog = onLog;

    this.socket = null;
    this.status = 'DISCONNECTED';
    this.manualClose = false;
    this.reconnectAttempts = 0;
    this.reconnectTimer = null;
    this.heartbeatTimer = null;
  }

  updateSettings({ wsBaseUrl, vehicleId }) {
    const changed =
      (wsBaseUrl !== undefined && wsBaseUrl !== this.wsBaseUrl) ||
      (vehicleId !== undefined && Number(vehicleId) !== this.vehicleId);
    if (wsBaseUrl !== undefined) this.wsBaseUrl = String(wsBaseUrl).replace(/\/+$/, '');
    if (vehicleId !== undefined) this.vehicleId = Number(vehicleId);

    if (changed && this.socket) {
      this.disconnect();
      this.connect();
    }
  }

  buildUrl() {
    return `${this.wsBaseUrl}/ws/${this.vehicleId}`;
  }

  connect() {
    this.clearTimers();
    this.manualClose = false;
    if (this.socket && (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const url = this.buildUrl();
    this._setStatus(this.reconnectAttempts > 0 ? 'RECONNECTING' : 'CONNECTING');
    this._emitLog('INFO', `Conectando WSS a ${url}`);

    try {
      this.socket = new WebSocket(url);
    } catch (err) {
      this._setStatus('ERROR');
      this._emitLog('ERROR', err?.message || 'No se pudo abrir WebSocket');
      this._scheduleReconnect();
      return;
    }

    this.socket.addEventListener('open', () => {
      this.reconnectAttempts = 0;
      this._setStatus('CONNECTED');
      this._emitLog('INFO', 'Sesión WSS abierta (navegador ↔ AWS EC2)');
      this._startHeartbeat();
    });

    this.socket.addEventListener('message', (event) => {
      this._handleMessage(event.data);
    });

    this.socket.addEventListener('error', () => {
      this._emitLog('ERROR', `Error WSS en ${url}`);
    });

    this.socket.addEventListener('close', (event) => {
      this._stopHeartbeat();
      this.socket = null;
      if (this.manualClose) {
        this._setStatus('DISCONNECTED');
        return;
      }
      this._setStatus('DISCONNECTED');
      const code = event.code || 1006;
      this._emitLog('WARN', `WSS desconectado (código ${code})`);
      if (typeof this.onDisconnectError === 'function') {
        this.onDisconnectError(`WSS desconectado (código ${code})`);
      }
      this._scheduleReconnect();
    });
  }

  disconnect() {
    this.manualClose = true;
    this.clearTimers();
    if (this.socket) {
      try {
        this.socket.close(1000, 'Cierre manual');
      } catch {
        // Ignorar
      }
      this.socket = null;
    }
    this._setStatus('DISCONNECTED');
  }

  _handleMessage(raw) {
    let payload;
    try {
      payload = JSON.parse(raw);
    } catch {
      this._emitLog('WARN', 'Mensaje WSS no JSON ignorado');
      return;
    }
    if (!payload || typeof payload !== 'object') return;
    if (payload.id_vehiculo !== undefined && Number(payload.id_vehiculo) !== this.vehicleId) {
      return;
    }
    if (typeof this.onEvent === 'function') {
      this.onEvent(payload);
    }
  }

  _scheduleReconnect() {
    if (this.manualClose) return;
    if (this.reconnectAttempts >= DEFAULT_NETWORK_CONFIG.wsReconnectMaxAttempts) {
      this._setStatus('ERROR');
      this._emitLog('ERROR', 'Límite de reconexión WSS alcanzado');
      return;
    }
    const delay = Math.min(
      DEFAULT_NETWORK_CONFIG.wsReconnectMaxMs,
      DEFAULT_NETWORK_CONFIG.wsReconnectBaseMs * 2 ** this.reconnectAttempts,
    );
    this.reconnectAttempts += 1;
    this._setStatus('RECONNECTING');
    this.reconnectTimer = setTimeout(() => this.connect(), delay);
  }

  _startHeartbeat() {
    this._stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (this.socket && this.socket.readyState === WebSocket.OPEN) {
        try {
          this.socket.send('ping');
        } catch {
          // Ignorar
        }
      }
    }, DEFAULT_NETWORK_CONFIG.wsHeartbeatMs);
  }

  _stopHeartbeat() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  clearTimers() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this._stopHeartbeat();
  }

  _setStatus(status) {
    this.status = status;
    if (typeof this.onStatusChange === 'function') {
      this.onStatusChange(status);
    }
  }

  _emitLog(level, message) {
    if (typeof this.onLog === 'function') {
      this.onLog(level, message);
    }
  }
}
