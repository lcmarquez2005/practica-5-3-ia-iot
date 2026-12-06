/**
 * Controlador puro de estados y arbitraje de seguridad (sin dependencias del DOM).
 * Estados: DESARMADO | GRABANDO | INTERPRETANDO | PROPUESTA | CONFIRMADO | ERROR
 */

import { DEFAULT_COMMAND_CATALOG } from './config.js';

export const SYSTEM_STATES = Object.freeze({
  DISARMED: 'DESARMADO',
  RECORDING: 'GRABANDO',
  INTERPRETING: 'INTERPRETANDO',
  PROPOSAL: 'PROPUESTA',
  CONFIRMED: 'CONFIRMADO',
  ERROR: 'ERROR',
});

export const MIN_DURATION_MS = 500;
export const MAX_DURATION_MS = 1000;

export class CommandController {
  constructor({ catalog = DEFAULT_COMMAND_CATALOG } = {}) {
    this.armed = false;
    this.localMode = true;
    this.state = SYSTEM_STATES.DISARMED;
    this.pendingProposal = null;
    this.activeDispatch = false;
    this.stopEpoch = 0;
    this.setCatalog(catalog);
  }

  setCatalog(catalog) {
    const list = Array.isArray(catalog) && catalog.length > 0 ? catalog : DEFAULT_COMMAND_CATALOG;
    this.catalogByName = new Map();
    for (const item of list) {
      if (item && item.activo !== false && item.nombre) {
        this.catalogByName.set(String(item.nombre).trim().toUpperCase(), {
          nombre: String(item.nombre).trim().toUpperCase(),
          codigo: Number(item.codigo),
          descripcion: String(item.descripcion || ''),
        });
      }
    }
  }

  setLocalMode(isLocal) {
    this.localMode = Boolean(isLocal);
    this.invalidateProposal('Cambio de modo');
    return this.localMode;
  }

  arm() {
    this.armed = true;
    this.pendingProposal = null;
    this.state = SYSTEM_STATES.DISARMED; // Listo para grabar sin propuesta activa
    return true;
  }

  disarm(reason = 'Desarme manual') {
    this.armed = false;
    this.pendingProposal = null;
    this.activeDispatch = false;
    this.state = SYSTEM_STATES.DISARMED;
    return reason;
  }

  beginRecording() {
    if (this.activeDispatch) {
      throw new Error('Hay un comando en tránsito; espera o presiona DETENER.');
    }
    this.pendingProposal = null;
    this.state = SYSTEM_STATES.RECORDING;
  }

  beginInterpreting() {
    this.pendingProposal = null;
    this.state = SYSTEM_STATES.INTERPRETING;
  }

  /**
   * Valida estrictamente la propuesta JSON devuelta por el servicio IA contra el catálogo real.
   */
  validateAndSetProposal(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      this.failAndDisarm('Respuesta JSON de IA inválida.');
      return { ok: false, reason: 'JSON inválido' };
    }

    if (typeof raw.valido !== 'boolean') {
      this.failAndDisarm('Campo "valido" ausente o de tipo incorrecto.');
      return { ok: false, reason: 'Campo valido inválido' };
    }

    const transcripcion = typeof raw.transcripcion === 'string' ? raw.transcripcion.trim() : '';

    if (!raw.valido) {
      this.pendingProposal = null;
      this.state = SYSTEM_STATES.DISARMED;
      return {
        ok: false,
        rejectedByPolicy: true,
        transcripcion,
        reason: typeof raw.razon === 'string' && raw.razon ? raw.razon : 'Instrucción rechazada por la IA',
      };
    }

    const codeName = typeof raw.codigo === 'string' ? raw.codigo.trim().toUpperCase() : '';
    const catalogEntry = this.catalogByName.get(codeName);
    if (!catalogEntry) {
      this.pendingProposal = null;
      this.state = SYSTEM_STATES.DISARMED;
      return { ok: false, rejectedByPolicy: true, transcripcion, reason: 'Código fuera del catálogo real' };
    }

    const duration = raw.duracion_ms;
    if (
      typeof duration !== 'number' ||
      !Number.isInteger(duration) ||
      duration < MIN_DURATION_MS ||
      duration > MAX_DURATION_MS
    ) {
      this.pendingProposal = null;
      this.state = SYSTEM_STATES.DISARMED;
      return {
        ok: false,
        rejectedByPolicy: true,
        transcripcion,
        reason: `Duración fuera de rango (${MIN_DURATION_MS}-${MAX_DURATION_MS} ms)`,
      };
    }

    this.pendingProposal = {
      valido: true,
      transcripcion,
      codigo: catalogEntry.nombre,
      codigo_numerico: catalogEntry.codigo,
      duracion_ms: duration,
      descripcion: catalogEntry.descripcion,
      epoch: this.stopEpoch,
    };
    this.state = SYSTEM_STATES.PROPOSAL;

    return { ok: true, proposal: this.pendingProposal };
  }

  confirmProposal() {
    if (!this.armed && !this.localMode) {
      throw new Error('Debes habilitar el control (ARMAR) antes de enviar comandos a AWS.');
    }
    if (!this.pendingProposal) {
      throw new Error('No hay propuesta vigente para confirmar.');
    }
    if (this.activeDispatch) {
      throw new Error('Ya existe un movimiento activo en proceso.');
    }

    const confirmed = { ...this.pendingProposal };
    this.pendingProposal = null;
    this.activeDispatch = true;
    this.state = SYSTEM_STATES.CONFIRMED;
    return confirmed;
  }

  finishDispatch({ ok, epoch }) {
    if (epoch !== this.stopEpoch) {
      // Respuesta tardía posterior a DETENER: ignorar por seguridad.
      return { ignored: true };
    }
    this.activeDispatch = false;
    this.state = ok ? SYSTEM_STATES.DISARMED : SYSTEM_STATES.ERROR;
    return { ignored: false };
  }

  invalidateProposal(reason = 'Propuesta descartada') {
    this.pendingProposal = null;
    if (this.state === SYSTEM_STATES.PROPOSAL || this.state === SYSTEM_STATES.RECORDING) {
      this.state = SYSTEM_STATES.DISARMED;
    }
    return reason;
  }

  failAndDisarm(reason = 'Fallo de comunicación') {
    this.armed = false;
    this.pendingProposal = null;
    this.activeDispatch = false;
    this.state = SYSTEM_STATES.ERROR;
    return reason;
  }

  /**
   * STOP prioritario inmediato sin pasar por IA.
   */
  triggerPriorityStop() {
    this.stopEpoch += 1;
    this.pendingProposal = null;
    this.activeDispatch = false;
    this.armed = false;
    this.state = SYSTEM_STATES.DISARMED;
    const stopEntry = this.catalogByName.get('DETENER') || { nombre: 'DETENER', codigo: 9 };
    return {
      codigo: stopEntry.nombre,
      codigo_numerico: stopEntry.codigo,
      epoch: this.stopEpoch,
    };
  }
}
