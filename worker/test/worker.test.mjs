// Pruebas del servidor de reservas. Cada protección tiene su prueba.
// Ejecutar: cd worker && node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { validar, diaValido, esc, correoUsuario, ics } from '../src/index.js';

const ORIGEN = 'https://charlescrews.github.io';
function kv() { const m = new Map(); return { m, get: async k => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } }; }
function env(extra = {}) { return { ALLOWED_ORIGIN: ORIGEN, ALLOWED_HOSTNAME: 'charlescrews.github.io', FROM_EMAIL: 'Demo <r@ejemplo.es>', NOTIFY_TO: 'carlos@ejemplo.es', TURNSTILE_SECRET: 's', RESEND_API_KEY: 'k', MAX_DIA: '3', RESERVAS_KV: kv(), ...extra }; }
function proximoLaborable() {
  const d = new Date(new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' }) + 'T12:00:00Z');
  for (;;) { d.setUTCDate(d.getUTCDate() + 1); const iso = d.toISOString().slice(0, 10); if (diaValido(iso)) return iso; }
}
const cuerpo = (cambios = {}) => ({ datos: { nombre: 'Lucía', email: 'lucia@despacho.es', tel: '+34 600 000 000', comunidades: 'De 50 a 150', acepto: true }, dia: proximoLaborable(), hora: '12:00', turnstile: 'token-de-prueba-xxxx', web: '', ...cambios });
function peticion(b, { origen = ORIGEN, metodo = 'POST', tipo = 'application/json', crudo } = {}) {
  return new Request('https://reservas.ejemplo.workers.dev/reserva', { method: metodo, headers: { Origin: origen, 'Content-Type': tipo }, body: metodo === 'POST' ? (crudo ?? JSON.stringify(b)) : undefined });
}
/* fetch simulado: Turnstile y Resend */
function simular({ turnstile = { success: true, hostname: 'charlescrews.github.io' }, resendOk = true, turnstileFalla = false } = {}) {
  const enviados = [];
  globalThis.fetch = async (url, op) => {
    if (String(url).includes('siteverify')) { if (turnstileFalla) throw new Error('caído'); return new Response(JSON.stringify(turnstile)); }
    if (String(url).includes('api.resend.com')) { enviados.push(JSON.parse(op.body)); return new Response('{}', { status: resendOk ? 200 : 500 }); }
    throw new Error('red no esperada: ' + url);
  };
  return enviados;
}

test('reserva correcta: 200, confirmación al usuario con calendario y aviso a Carlos', async () => {
  const e = env(), env_ = simular();
  const r = await worker.fetch(peticion(cuerpo()), e);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), ORIGEN);
  assert.equal(env_.length, 2);
  assert.deepEqual(env_[0].to, ['lucia@despacho.es']);
  assert.equal(env_[0].attachments[0].filename, 'clase-afcademia.ics');
  assert.deepEqual(env_[1].to, ['carlos@ejemplo.es']);
});

test('protección: solo acepta peticiones desde la web de la propuesta', async () => {
  const enviados = simular();
  const r = await worker.fetch(peticion(cuerpo(), { origen: 'https://malo.ejemplo' }), env());
  assert.equal(r.status, 403); assert.equal(enviados.length, 0);
});

test('protección: sin verificación de Turnstile válida no se envía nada', async () => {
  let enviados = simular({ turnstile: { success: false } });
  assert.equal((await worker.fetch(peticion(cuerpo()), env())).status, 403); assert.equal(enviados.length, 0);
  enviados = simular({ turnstile: { success: true, hostname: 'otro.ejemplo' } });
  assert.equal((await worker.fetch(peticion(cuerpo()), env())).status, 403, 'token de otra web'); assert.equal(enviados.length, 0);
  enviados = simular({ turnstileFalla: true });
  assert.equal((await worker.fetch(peticion(cuerpo()), env())).status, 403, 'si Turnstile no responde, se rechaza'); assert.equal(enviados.length, 0);
  enviados = simular();
  assert.equal((await worker.fetch(peticion(cuerpo({ turnstile: '' })), env())).status, 403, 'sin token');
});

test('protección: límite de reservas por día y por email', async () => {
  const e = env({ MAX_DIA: '3' }); simular();
  const emails = ['a@x.es', 'b@x.es', 'c@x.es', 'd@x.es'];
  const codigos = [];
  for (const m of emails) codigos.push((await worker.fetch(peticion(cuerpo({ datos: { ...cuerpo().datos, email: m } })), e)).status);
  assert.deepEqual(codigos, [200, 200, 200, 429]);
  const e2 = env({ MAX_DIA: '50' }); simular();
  const mismos = [];
  for (let i = 0; i < 3; i++) mismos.push((await worker.fetch(peticion(cuerpo()), e2)).status);
  assert.deepEqual(mismos, [200, 200, 429], 'como mucho 2 correos al día a la misma dirección');
});

test('protección: valida los datos en el servidor', () => {
  const ok = cuerpo();
  assert.equal(validar(ok).ok, true);
  assert.equal(validar({ ...ok, datos: { ...ok.datos, email: 'no-es-email' } }).error, 'email');
  assert.equal(validar({ ...ok, datos: { ...ok.datos, email: 'a@b.es, c@d.es' } }).error, 'email', 'una sola dirección');
  assert.equal(validar({ ...ok, datos: { ...ok.datos, nombre: 'x' } }).error, 'nombre');
  assert.equal(validar({ ...ok, datos: { ...ok.datos, acepto: 'true' } }).error, 'consentimiento');
  assert.equal(validar({ ...ok, datos: { ...ok.datos, comunidades: 'Mil' } }).error, 'comunidades');
  assert.equal(validar({ ...ok, hora: '23:00' }).error, 'hora');
  assert.equal(validar({ ...ok, web: 'http://spam' }).error, 'trampa', 'campo trampa');
});

test('protección: solo días laborables, no festivos y en los próximos 45 días', () => {
  assert.equal(diaValido('2026-12-08', '2026-12-01'), false, 'festivo');
  assert.equal(diaValido('2026-12-05', '2026-12-01'), false, 'sábado');
  assert.equal(diaValido('2026-12-01', '2026-12-01'), false, 'hoy no');
  assert.equal(diaValido('2027-03-01', '2026-12-01'), false, 'demasiado lejos');
  assert.equal(diaValido('2026-12-03', '2026-12-01'), true);
  assert.equal(diaValido('2026-02-30', '2026-01-01'), false, 'fecha imposible');
});

test('protección: tamaño, tipo y método', async () => {
  simular();
  assert.equal((await worker.fetch(peticion(null, { crudo: JSON.stringify({ ...cuerpo(), relleno: 'x'.repeat(5000) }) }), env())).status, 413);
  assert.equal((await worker.fetch(peticion(cuerpo(), { tipo: 'text/plain' }), env())).status, 415);
  assert.equal((await worker.fetch(peticion(null, { metodo: 'GET' }), env())).status, 405);
  assert.equal((await worker.fetch(peticion(null, { crudo: '{roto' }), env())).status, 400);
});

test('protección: el nombre no mete HTML en el correo', () => {
  const c = correoUsuario({ nombre: '<img src=x onerror=alert(1)>', dia: '2026-12-03', hora: '12:00' });
  assert.ok(!c.html.includes('<img src=x'));
  assert.ok(c.html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.equal(esc('"\'<>&'), '&quot;&#39;&lt;&gt;&amp;');
});

test('si Resend falla, avisa del error', async () => {
  simular({ resendOk: false });
  assert.equal((await worker.fetch(peticion(cuerpo()), env())).status, 502);
});

test('preflight CORS solo para la web de la propuesta', async () => {
  const r = await worker.fetch(new Request('https://x.workers.dev/reserva', { method: 'OPTIONS', headers: { Origin: ORIGEN } }), env());
  assert.equal(r.status, 204); assert.equal(r.headers.get('Access-Control-Allow-Origin'), ORIGEN);
});

test('archivo de calendario: 12:00 a 12:30, hora de Madrid', () => {
  const t = ics('2026-12-03', '12:00');
  assert.match(t, /DTSTART;TZID=Europe\/Madrid:20261203T120000/);
  assert.match(t, /DTEND;TZID=Europe\/Madrid:20261203T123000/);
});
