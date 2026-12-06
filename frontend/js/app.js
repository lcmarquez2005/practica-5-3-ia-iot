/**
 * Orquestador principal de la Práctica 5.3 — Control por voz mediante IA, REST y WSS.
 */

import { AiClient } from './ai-client.js';
import { ApiClient } from './api-client.js';
import { AudioManager } from './audio-manager.js';
import { CommandController, SYSTEM_STATES } from './command-controller.js';
import {
  DEFAULT_COMMAND_CATALOG,
  loadPersistedSettings,
  savePersistedSettings,
  validateNetworkSettings,
} from './config.js';
import { VoiceUI } from './ui.js';
import { WsClient } from './ws-client.js';

const ui = new VoiceUI();
let settings = loadPersistedSettings();
ui.fillSettingsForm(settings);

const controller = new CommandController({ catalog: DEFAULT_COMMAND_CATALOG });
const apiClient = new ApiClient({
  apiBaseUrl: settings.apiBaseUrl,
  vehicleId: settings.vehicleId,
});
const aiClient = new AiClient({
  voiceBaseUrl: settings.voiceBaseUrl,
  voiceToken: settings.voiceToken,
});

const wsClient = new WsClient({
  wsBaseUrl: settings.wsBaseUrl,
  vehicleId: settings.vehicleId,
  onStatusChange: (status) => {
    const map = {
      CONNECTED: ['WSS: Conectado', 'ok'],
      CONNECTING: ['WSS: Conectando...', 'warn'],
      RECONNECTING: ['WSS: Reconectando...', 'warn'],
      DISCONNECTED: ['WSS: Desconectado', 'secondary'],
      ERROR: ['WSS: Error', 'err'],
    };
    const [label, level] = map[status] || ['WSS: Desconectado', 'secondary'];
    ui.setBadge(ui.el.badgeWss, label, level);
  },
  onEvent: (payload) => {
    const name = payload.comando || payload.evento || 'EVENTO';
    const code = payload.codigo !== undefined ? `#${payload.codigo}` : '';
    ui.setWssEvent(`${payload.evento || 'WSS'}: ${name} ${code} (vehículo ${payload.id_vehiculo ?? settings.vehicleId})`);
    ui.appendLog('OK', `Evento WSS recibido: ${JSON.stringify(payload)}`);
  },
  onDisconnectError: (msg) => {
    controller.failAndDisarm(msg);
    syncUiState();
    ui.showProposal(null);
    ui.appendLog('ERROR', `${msg}. Propuestas invalidadas y control desarmado.`);
  },
  onLog: (level, msg) => ui.appendLog(level, msg),
});

const audioManager = new AudioManager({
  onProgress: (sec) => ui.setTimer(sec),
  onWaveform: (samples) => ui.drawWaveform(samples),
  onAutoStop: () => finishRecordingFlow(),
});

function syncUiState() {
  ui.el.toggleArm.checked = controller.armed;
  ui.el.toggleLocalMode.checked = controller.localMode;
  ui.setStateBadge(controller.state, controller.armed);
  ui.setModeBadge(controller.localMode);
  ui.setRecordingControls({
    isRecording: controller.state === SYSTEM_STATES.RECORDING,
    isBusy: controller.state === SYSTEM_STATES.INTERPRETING || controller.activeDispatch,
  });
}

async function refreshDiagnostics() {
  ui.appendLog('INFO', 'Verificando disponibilidad de IA, API AWS y catálogo...');
  const [aiHealth, apiHealth, catalogRes] = await Promise.all([
    aiClient.checkHealth(),
    apiClient.checkHealth(),
    apiClient.fetchCatalog(),
  ]);

  if (aiHealth.ok) {
    const prov = ui.el.selectProvider.value;
    const ready = aiHealth.data?.providers?.[prov];
    ui.setBadge(ui.el.badgeAi, ready ? `IA (${prov}): Lista` : `IA (${prov}): Sin clave`, ready ? 'ok' : 'warn');
  } else {
    ui.setBadge(ui.el.badgeAi, 'IA: No disponible', 'err');
    ui.appendLog('WARN', `Servicio auxiliar IA: ${aiHealth.error}`);
  }

  if (apiHealth.ok) {
    ui.setBadge(ui.el.badgeApi, 'API AWS: En línea', 'ok');
  } else {
    ui.setBadge(ui.el.badgeApi, 'API AWS: Error', 'err');
    ui.appendLog('WARN', `API AWS: ${apiHealth.error}`);
  }

  if (catalogRes.ok && Array.isArray(catalogRes.data) && catalogRes.data.length > 0) {
    controller.setCatalog(catalogRes.data);
    ui.setBadge(ui.el.badgeRds, 'RDS: Catálogo OK', 'ok');
    ui.appendLog('OK', `Catálogo real sincronizado (${catalogRes.data.length} comandos).`);
  } else {
    ui.setBadge(ui.el.badgeRds, 'RDS: Sin verificar', 'secondary');
  }
}

async function startRecordingFlow() {
  try {
    controller.beginRecording();
    syncUiState();
    ui.showProposal(null);
    ui.setTimer(0);
    ui.setMicStatus('Grabando audio en español... Habla claro (máx. 8 s).');
    await audioManager.startRecording();
    ui.appendLog('INFO', 'Grabación iniciada (micrófono activo).');
  } catch (err) {
    controller.invalidateProposal('Error de micrófono');
    syncUiState();
    ui.clearWaveform();
    ui.setMicStatus(`Micrófono no disponible o denegado (${err.message}). Usa la entrada de texto de prueba.`);
    ui.appendLog('WARN', `Micrófono inaccesible: ${err.message}`);
  }
}

async function finishRecordingFlow() {
  if (!audioManager.isRecording) return;
  try {
    const result = await audioManager.stopRecording();
    ui.clearWaveform();
    if (result.cancelled) {
      controller.invalidateProposal('Grabación cancelada');
      syncUiState();
      ui.setMicStatus('Grabación cancelada.');
      return;
    }

    controller.beginInterpreting();
    syncUiState();
    const provider = ui.el.selectProvider.value;
    ui.setMicStatus(`Interpretando ${result.durationS} s con ${provider}...`);

    const aiRes = await aiClient.interpretAudio({
      blob: result.blob,
      mimeType: result.mimeType,
      durationS: result.durationS,
      provider,
    });
    handleAiResponse(aiRes);
  } catch (err) {
    controller.failAndDisarm(err.message);
    syncUiState();
    ui.clearWaveform();
    ui.setMicStatus(`Error al finalizar grabación: ${err.message}`);
    ui.appendLog('ERROR', err.message);
  }
}

function cancelRecordingFlow() {
  audioManager.cancelRecording();
  controller.invalidateProposal('Grabación cancelada');
  syncUiState();
  ui.clearWaveform();
  ui.setTimer(0);
  ui.setMicStatus('Grabación cancelada por el usuario.');
  ui.appendLog('INFO', 'Grabación cancelada y pistas liberadas.');
}

async function sendFallbackTextFlow() {
  const text = ui.el.inputFallbackText.value.trim();
  if (!text) return;
  try {
    controller.beginInterpreting();
    syncUiState();
    const provider = ui.el.selectProvider.value;
    ui.appendLog('INFO', `Interpretando texto de prueba con ${provider}: "${text}"`);
    const aiRes = await aiClient.interpretText({ textInput: text, provider });
    handleAiResponse(aiRes);
  } catch (err) {
    controller.failAndDisarm(err.message);
    syncUiState();
    ui.appendLog('ERROR', err.message);
  }
}

function handleAiResponse(aiRes) {
  if (!aiRes.ok) {
    controller.failAndDisarm(aiRes.error);
    syncUiState();
    ui.showProposal(null);
    ui.setMicStatus(aiRes.isQuota ? 'Cuota gratuita agotada (429). No se activan pagos.' : aiRes.error);
    ui.appendLog('ERROR', aiRes.error);
    return;
  }

  const validation = controller.validateAndSetProposal(aiRes.data);
  syncUiState();

  if (!validation.ok) {
    ui.showProposal(null, aiRes.data, aiRes.data.latencia_ms);
    ui.setMicStatus(`Propuesta rechazada: ${validation.reason}`);
    ui.appendLog('WARN', `Instrucción rechazada (${validation.reason}): "${validation.transcripcion || ''}"`);
    return;
  }

  ui.showProposal(validation.proposal, aiRes.data, aiRes.data.latencia_ms);
  ui.setMicStatus('Propuesta lista. Revisa y pulsa "Confirmar y enviar" o "Descartar".');
  ui.appendLog(
    'OK',
    `Propuesta IA: ${validation.proposal.codigo} (#${validation.proposal.codigo_numerico}) [${aiRes.data.latencia_ms} ms]`,
  );
}

async function confirmAndDispatchFlow() {
  let confirmed;
  try {
    confirmed = controller.confirmProposal();
    syncUiState();
  } catch (err) {
    ui.appendLog('WARN', err.message);
    return;
  }

  if (controller.localMode) {
    controller.finishDispatch({ ok: true, epoch: confirmed.epoch });
    syncUiState();
    ui.setHttpStatus(`LOCAL SIMULADO: ${confirmed.codigo} (#${confirmed.codigo_numerico}) — sin envío HTTP`);
    ui.appendLog('OK', `Modo LOCAL: confirmado ${confirmed.codigo} (${confirmed.duracion_ms} ms) sin enviar a AWS.`);
    return;
  }

  const res = await apiClient.sendMovement({ codigo: confirmed.codigo_numerico });
  const finish = controller.finishDispatch({ ok: res.ok, epoch: confirmed.epoch });
  syncUiState();

  if (finish.ignored) {
    ui.appendLog('WARN', 'Respuesta HTTP tardía ignorada tras DETENER.');
    return;
  }

  if (!res.ok) {
    controller.failAndDisarm(res.error);
    syncUiState();
    ui.setHttpStatus(`Error HTTP ${res.status}: ${res.error}`);
    ui.appendLog('ERROR', `Fallo REST al enviar comando: ${res.error}`);
    return;
  }

  ui.setHttpStatus(`HTTP ${res.status} OK: ${res.data?.comando || confirmed.codigo} (#${confirmed.codigo_numerico})`);
  ui.appendLog('OK', `HTTP ${res.status} aceptado por EC2 para ${confirmed.codigo}. Esperando evento WSS...`);
}

async function triggerStopFlow() {
  if (audioManager.isRecording) {
    audioManager.cancelRecording();
    ui.clearWaveform();
    ui.setTimer(0);
  }
  const stopCmd = controller.triggerPriorityStop();
  syncUiState();
  ui.showProposal(null);
  ui.appendLog('WARN', 'DETENER prioritario activado (directo sin IA).');

  if (controller.localMode) {
    ui.setHttpStatus('LOCAL: DETENER (#9) ejecutado localmente');
    return;
  }

  const res = await apiClient.sendMovement({ codigo: stopCmd.codigo_numerico, origin: 'VOZ_STOP_DIRECTO' });
  if (res.ok) {
    ui.setHttpStatus(`HTTP ${res.status} OK: DETENER (#9) directo`);
    ui.appendLog('OK', 'DETENER (#9) aceptado por AWS EC2.');
  } else {
    ui.setHttpStatus(`Error enviando DETENER: ${res.error}`);
    ui.appendLog('ERROR', `No se pudo enviar DETENER a EC2: ${res.error}`);
  }
}

// Eventos UI
ui.el.toggleArm.addEventListener('change', () => {
  if (ui.el.toggleArm.checked) {
    controller.arm();
    ui.appendLog('INFO', 'Sistema ARMADO para envío tras confirmación.');
  } else {
    controller.disarm('Desarmado por usuario');
    ui.showProposal(null);
    ui.appendLog('INFO', 'Sistema DESARMADO.');
  }
  syncUiState();
});

ui.el.toggleLocalMode.addEventListener('change', () => {
  const isLocal = ui.el.toggleLocalMode.checked;
  controller.setLocalMode(isLocal);
  ui.showProposal(null);
  syncUiState();
  ui.appendLog('INFO', isLocal ? 'Modo LOCAL activado (sin REST).' : 'Modo REMOTO AWS activado.');
});

ui.el.btnStop.addEventListener('click', triggerStopFlow);
ui.el.btnRecord.addEventListener('click', startRecordingFlow);
ui.el.btnFinishRecord.addEventListener('click', finishRecordingFlow);
ui.el.btnCancelRecord.addEventListener('click', cancelRecordingFlow);
ui.el.btnSendText.addEventListener('click', sendFallbackTextFlow);
ui.el.btnConfirm.addEventListener('click', confirmAndDispatchFlow);
ui.el.btnReject.addEventListener('click', () => {
  controller.invalidateProposal('Descartado por operador');
  ui.showProposal(null);
  syncUiState();
  ui.appendLog('INFO', 'Propuesta descartada por el operador.');
});
ui.el.btnCheckHealth.addEventListener('click', refreshDiagnostics);
ui.el.btnClearConsole.addEventListener('click', () => ui.clearConsole());

ui.el.settingsForm.addEventListener('submit', (event) => {
  event.preventDefault();
  try {
    settings = validateNetworkSettings({
      apiBaseUrl: ui.el.cfgApiUrl.value,
      wsBaseUrl: ui.el.cfgWsUrl.value,
      voiceBaseUrl: ui.el.cfgVoiceUrl.value,
      vehicleId: ui.el.cfgVehicleId.value,
      voiceToken: ui.el.cfgVoiceToken.value,
    });
    savePersistedSettings(settings);
    apiClient.updateSettings({ apiBaseUrl: settings.apiBaseUrl, vehicleId: settings.vehicleId });
    aiClient.updateSettings({ voiceBaseUrl: settings.voiceBaseUrl, voiceToken: settings.voiceToken });
    wsClient.updateSettings({ wsBaseUrl: settings.wsBaseUrl, vehicleId: settings.vehicleId });
    ui.appendLog('OK', 'Configuración guardada y clientes actualizados.');
    refreshDiagnostics();
  } catch (err) {
    ui.appendLog('ERROR', err.message);
  }
});

ui.el.btnResetSettings.addEventListener('click', () => {
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.clear();
  }
  settings = loadPersistedSettings();
  ui.fillSettingsForm(settings);
  ui.appendLog('INFO', 'Configuración restaurada.');
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    triggerStopFlow();
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (audioManager.isRecording) cancelRecordingFlow();
    controller.invalidateProposal('Página oculta');
    ui.showProposal(null);
    syncUiState();
  }
});

// Inicialización segura: arranca DESARMADO y en modo LOCAL
syncUiState();
if (!AudioManager.isSupported()) {
  ui.setMicStatus('Micrófono no soportado en este navegador/contexto. Usa la entrada de texto de prueba.');
}
wsClient.connect();
refreshDiagnostics();
