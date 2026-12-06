import test from 'node:test';
import assert from 'node:assert/strict';

import { CommandController, SYSTEM_STATES } from '../frontend/js/command-controller.js';
import { DEFAULT_COMMAND_CATALOG, validateNetworkSettings } from '../frontend/js/config.js';

test('inicia DESARMADO y en modo LOCAL por defecto', () => {
  const ctrl = new CommandController();
  assert.equal(ctrl.armed, false);
  assert.equal(ctrl.localMode, true);
  assert.equal(ctrl.state, SYSTEM_STATES.DISARMED);
});

test('valida cada comando del catálogo real con duración acotada 500-1000 ms', () => {
  const ctrl = new CommandController({ catalog: DEFAULT_COMMAND_CATALOG });
  for (const item of DEFAULT_COMMAND_CATALOG) {
    const res = ctrl.validateAndSetProposal({
      valido: true,
      transcripcion: `ejecuta ${item.nombre.toLowerCase()}`,
      codigo: item.nombre,
      duracion_ms: 600,
    });
    assert.equal(res.ok, true);
    assert.equal(ctrl.state, SYSTEM_STATES.PROPOSAL);
    assert.equal(res.proposal.codigo_numerico, item.codigo);
  }
});

test('rechaza código desconocido, duración negativa/excesiva, tipos erróneos y orden negada', () => {
  const ctrl = new CommandController();

  const unknown = ctrl.validateAndSetProposal({
    valido: true,
    transcripcion: 'salta alto',
    codigo: 'SALTAR',
    duracion_ms: 600,
  });
  assert.equal(unknown.ok, false);
  assert.equal(ctrl.pendingProposal, null);

  const negativeDur = ctrl.validateAndSetProposal({
    valido: true,
    transcripcion: 'avanza',
    codigo: 'AVANZAR',
    duracion_ms: -200,
  });
  assert.equal(negativeDur.ok, false);

  const excessiveDur = ctrl.validateAndSetProposal({
    valido: true,
    transcripcion: 'avanza',
    codigo: 'AVANZAR',
    duracion_ms: 2500,
  });
  assert.equal(excessiveDur.ok, false);

  const badTypes = ctrl.validateAndSetProposal({
    valido: 'true',
    transcripcion: 'avanza',
    codigo: 'AVANZAR',
    duracion_ms: 600,
  });
  assert.equal(badTypes.ok, false);
  assert.equal(ctrl.state, SYSTEM_STATES.ERROR);

  const negated = ctrl.validateAndSetProposal({
    valido: false,
    transcripcion: 'no avances',
    codigo: null,
    duracion_ms: 0,
    razon: 'Negación detectada',
  });
  assert.equal(negated.ok, false);
  assert.equal(negated.rejectedByPolicy, true);
});

test('exige armado en modo remoto y DETENER ignora respuestas tardías', () => {
  const ctrl = new CommandController();
  ctrl.setLocalMode(false);

  ctrl.validateAndSetProposal({
    valido: true,
    transcripcion: 'sube el brazo',
    codigo: 'SUBIR_BRAZO',
    duracion_ms: 700,
  });

  assert.throws(() => ctrl.confirmProposal(), /ARMAR/);

  ctrl.arm();
  ctrl.validateAndSetProposal({
    valido: true,
    transcripcion: 'sube el brazo',
    codigo: 'SUBIR_BRAZO',
    duracion_ms: 700,
  });
  const confirmed = ctrl.confirmProposal();
  assert.equal(confirmed.codigo_numerico, 5);
  assert.equal(ctrl.state, SYSTEM_STATES.CONFIRMED);

  const stop = ctrl.triggerPriorityStop();
  assert.equal(stop.codigo_numerico, 9);
  assert.equal(ctrl.armed, false);

  const late = ctrl.finishDispatch({ ok: true, epoch: confirmed.epoch });
  assert.equal(late.ignored, true);
});

test('validateNetworkSettings bloquea mixed content en HTTPS', () => {
  assert.throws(
    () =>
      validateNetworkSettings(
        {
          vehicleId: 1,
          apiBaseUrl: 'http://54.82.137.170',
          voiceBaseUrl: 'https://54.82.137.170',
          wsBaseUrl: 'wss://54.82.137.170',
        },
        'https:',
      ),
    /Mixed Content/,
  );

  const ok = validateNetworkSettings(
    {
      vehicleId: 1,
      apiBaseUrl: 'https://54.82.137.170',
      voiceBaseUrl: 'https://54.82.137.170',
      wsBaseUrl: 'wss://54.82.137.170',
    },
    'https:',
  );
  assert.equal(ok.vehicleId, 1);
});
