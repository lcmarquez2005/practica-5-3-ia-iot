/**
 * Capa de presentación (DOM) segura usando exclusivamente textContent.
 */

export class VoiceUI {
  constructor() {
    this.el = {
      badgeState: document.getElementById('badgeState'),
      badgeAi: document.getElementById('badgeAi'),
      badgeApi: document.getElementById('badgeApi'),
      badgeWss: document.getElementById('badgeWss'),
      badgeRds: document.getElementById('badgeRds'),
      badgeMode: document.getElementById('badgeMode'),
      badgeLatency: document.getElementById('badgeLatency'),
      toggleArm: document.getElementById('toggleArm'),
      toggleLocalMode: document.getElementById('toggleLocalMode'),
      btnStop: document.getElementById('btnStop'),
      selectProvider: document.getElementById('selectProvider'),
      btnCheckHealth: document.getElementById('btnCheckHealth'),
      recordingTimer: document.getElementById('recordingTimer'),
      waveformCanvas: document.getElementById('waveformCanvas'),
      btnRecord: document.getElementById('btnRecord'),
      btnFinishRecord: document.getElementById('btnFinishRecord'),
      btnCancelRecord: document.getElementById('btnCancelRecord'),
      micStatusBox: document.getElementById('micStatusBox'),
      inputFallbackText: document.getElementById('inputFallbackText'),
      btnSendText: document.getElementById('btnSendText'),
      txtTranscript: document.getElementById('txtTranscript'),
      txtProposedCode: document.getElementById('txtProposedCode'),
      txtProposedDuration: document.getElementById('txtProposedDuration'),
      txtJsonProposal: document.getElementById('txtJsonProposal'),
      btnConfirm: document.getElementById('btnConfirm'),
      btnReject: document.getElementById('btnReject'),
      txtHttpStatus: document.getElementById('txtHttpStatus'),
      txtWssEvent: document.getElementById('txtWssEvent'),
      consoleLog: document.getElementById('consoleLog'),
      btnClearConsole: document.getElementById('btnClearConsole'),
      settingsForm: document.getElementById('settingsForm'),
      cfgApiUrl: document.getElementById('cfgApiUrl'),
      cfgWsUrl: document.getElementById('cfgWsUrl'),
      cfgVoiceUrl: document.getElementById('cfgVoiceUrl'),
      cfgVehicleId: document.getElementById('cfgVehicleId'),
      cfgVoiceToken: document.getElementById('cfgVoiceToken'),
      btnResetSettings: document.getElementById('btnResetSettings'),
    };
    this.clearWaveform();
  }

  setStateBadge(state, armed) {
    const label = armed ? `${state} (ARMADO)` : state;
    this.el.badgeState.textContent = `Estado: ${label}`;
    let cls = 'badge text-bg-secondary';
    if (state === 'GRABANDO') cls = 'badge text-bg-danger';
    else if (state === 'INTERPRETANDO') cls = 'badge text-bg-info';
    else if (state === 'PROPUESTA') cls = 'badge text-bg-warning';
    else if (state === 'CONFIRMADO') cls = 'badge text-bg-success';
    else if (state === 'ERROR') cls = 'badge text-bg-danger';
    else if (armed) cls = 'badge text-bg-success';
    this.el.badgeState.className = cls;
  }

  setModeBadge(isLocal) {
    this.el.badgeMode.textContent = isLocal ? 'Modo: LOCAL' : 'Modo: REMOTO AWS';
    this.el.badgeMode.className = isLocal ? 'badge text-bg-info' : 'badge text-bg-warning';
  }

  setBadge(element, label, status) {
    element.textContent = label;
    if (status === 'ok') element.className = 'badge text-bg-success';
    else if (status === 'warn') element.className = 'badge text-bg-warning';
    else if (status === 'err') element.className = 'badge text-bg-danger';
    else element.className = 'badge text-bg-secondary';
  }

  setRecordingControls({ isRecording, isBusy }) {
    this.el.btnRecord.disabled = isRecording || isBusy;
    this.el.btnFinishRecord.disabled = !isRecording;
    this.el.btnCancelRecord.disabled = !isRecording;
    this.el.btnRecord.classList.toggle('recording-pulse', isRecording);
  }

  setTimer(seconds) {
    this.el.recordingTimer.textContent = `${Number(seconds).toFixed(1)} s / 8.0 s`;
  }

  setMicStatus(message) {
    this.el.micStatusBox.textContent = message;
  }

  showProposal(proposalOrNull, rawJson = null, latencyMs = null) {
    if (latencyMs !== null && latencyMs !== undefined) {
      this.el.badgeLatency.textContent = `Latencia: ${latencyMs} ms`;
    }
    if (!proposalOrNull) {
      this.el.txtTranscript.textContent = rawJson?.transcripcion || '—';
      this.el.txtProposedCode.textContent = '—';
      this.el.txtProposedDuration.textContent = '—';
      this.el.txtJsonProposal.textContent = rawJson ? JSON.stringify(rawJson, null, 2) : '{}';
      this.el.btnConfirm.disabled = true;
      this.el.btnReject.disabled = true;
      return;
    }

    this.el.txtTranscript.textContent = proposalOrNull.transcripcion || '—';
    this.el.txtProposedCode.textContent = `${proposalOrNull.codigo} (#${proposalOrNull.codigo_numerico})`;
    this.el.txtProposedDuration.textContent = `${proposalOrNull.duracion_ms} ms`;
    this.el.txtJsonProposal.textContent = JSON.stringify(rawJson || proposalOrNull, null, 2);
    this.el.btnConfirm.disabled = false;
    this.el.btnReject.disabled = false;
  }

  setHttpStatus(text) {
    this.el.txtHttpStatus.textContent = text;
  }

  setWssEvent(text) {
    this.el.txtWssEvent.textContent = text;
  }

  drawWaveform(samples) {
    const canvas = this.el.waveformCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { width, height } = canvas;
    ctx.fillStyle = '#020617';
    ctx.fillRect(0, 0, width, height);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#38bdf8';
    ctx.beginPath();

    const slice = width / samples.length;
    let x = 0;
    for (let i = 0; i < samples.length; i += 1) {
      const v = samples[i] / 128.0;
      const y = (v * height) / 2;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
      x += slice;
    }
    ctx.lineTo(width, height / 2);
    ctx.stroke();
  }

  clearWaveform() {
    const canvas = this.el.waveformCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#020617';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, canvas.height / 2);
    ctx.lineTo(canvas.width, canvas.height / 2);
    ctx.stroke();
  }

  appendLog(level, message) {
    const entry = document.createElement('div');
    entry.className = 'console-entry';
    const time = new Date().toLocaleTimeString('es-MX', { hour12: false });
    const colorClass =
      level === 'ERROR'
        ? 'text-danger'
        : level === 'WARN'
          ? 'text-warning'
          : level === 'OK'
            ? 'text-success'
            : 'text-info';

    const spanTime = document.createElement('span');
    spanTime.className = 'text-secondary me-2';
    spanTime.textContent = `[${time}]`;

    const spanLevel = document.createElement('span');
    spanLevel.className = `${colorClass} fw-bold me-2`;
    spanLevel.textContent = level;

    const spanMsg = document.createElement('span');
    spanMsg.textContent = String(message);

    entry.append(spanTime, spanLevel, spanMsg);
    this.el.consoleLog.appendChild(entry);
    this.el.consoleLog.scrollTop = this.el.consoleLog.scrollHeight;
  }

  clearConsole() {
    this.el.consoleLog.textContent = '';
  }

  fillSettingsForm(settings) {
    this.el.cfgApiUrl.value = settings.apiBaseUrl;
    this.el.cfgWsUrl.value = settings.wsBaseUrl;
    this.el.cfgVoiceUrl.value = settings.voiceBaseUrl;
    this.el.cfgVehicleId.value = String(settings.vehicleId);
    this.el.cfgVoiceToken.value = settings.voiceToken || '';
  }
}
