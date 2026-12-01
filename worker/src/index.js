/* Servidor de reservas de la demo (Cloudflare Worker).
   Recibe la reserva de la web, la comprueba y envía dos correos con Resend:
   la confirmación a quien reserva (con el archivo de calendario) y el aviso a Carlos.
   No guarda los datos de la reserva: solo cuenta reservas por día en KV para poner un límite.
   Secretos (nunca en el repositorio): TURNSTILE_SECRET, RESEND_API_KEY, NOTIFY_TO. */

export const HORAS = ['9:30', '12:00', '16:30'];
export const FESTIVOS = ['2026-12-08', '2026-12-25', '2027-01-01', '2027-01-06', '2027-03-01', '2027-03-25', '2027-03-26'];
const COMUNIDADES = ['Menos de 50', 'De 50 a 150', 'Más de 150'];
const MAX_BYTES = 4096;
const SEM_L = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

const limpio = (v, n) => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n) : '';
export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hoyMadrid = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });

/* Día válido: formato fijo, laborable, no festivo, desde mañana y como mucho a 45 días */
export function diaValido(iso, hoy = hoyMadrid()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const d = new Date(iso + 'T12:00:00Z'), h = new Date(hoy + 'T12:00:00Z');
  if (isNaN(d) || d.toISOString().slice(0, 10) !== iso) return false;
  const dias = Math.round((d - h) / 86400000), w = d.getUTCDay();
  return dias >= 1 && dias <= 45 && w !== 0 && w !== 6 && !FESTIVOS.includes(iso);
}
export const fechaLarga = iso => { const d = new Date(iso + 'T12:00:00Z'); return `${SEM_L[d.getUTCDay()]} ${d.getUTCDate()} de ${MES[d.getUTCMonth()]}`; };

/* Comprueba la reserva. Devuelve { ok, datos } o { ok:false, error } */
export function validar(b, hoy) {
  if (!b || typeof b !== 'object') return { ok: false, error: 'formato' };
  if (limpio(b.web, 200)) return { ok: false, error: 'trampa' };          // campo trampa para robots
  const d = b.datos && typeof b.datos === 'object' ? b.datos : {};
  const nombre = limpio(d.nombre, 80), email = limpio(d.email, 120).toLowerCase(), tel = limpio(d.tel, 20), comunidades = limpio(d.comunidades, 30);
  if (nombre.length < 2) return { ok: false, error: 'nombre' };
  if (!/^[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[a-z]{2,}$/i.test(email)) return { ok: false, error: 'email' };
  if (tel && !/^[+\d][\d\s]{8,16}$/.test(tel)) return { ok: false, error: 'tel' };
  if (!COMUNIDADES.includes(comunidades)) return { ok: false, error: 'comunidades' };
  if (d.acepto !== true) return { ok: false, error: 'consentimiento' };
  if (!diaValido(b.dia, hoy)) return { ok: false, error: 'dia' };
  if (!HORAS.includes(b.hora)) return { ok: false, error: 'hora' };
  if (typeof b.turnstile !== 'string' || b.turnstile.length < 10 || b.turnstile.length > 2048) return { ok: false, error: 'verificacion' };
  return { ok: true, datos: { nombre, email, tel, comunidades, dia: b.dia, hora: b.hora, turnstile: b.turnstile } };
}

function cors(env) {
  return { 'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' };
}
const json = (env, status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', ...cors(env) } });

async function verificarTurnstile(env, token, ip) {
  try {
    const f = new FormData(); f.append('secret', env.TURNSTILE_SECRET); f.append('response', token); if (ip) f.append('remoteip', ip);
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: f });
    const v = await r.json();
    return v.success === true && (!env.ALLOWED_HOSTNAME || v.hostname === env.ALLOWED_HOSTNAME);
  } catch (e) { return false; }   // si Cloudflare no responde, no se deja pasar
}

async function sha256(s) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }

/* Límites: reservas por día en total y por email (para que nadie use la demo para mandar correos a terceros) */
async function dentroDelLimite(env, email) {
  const hoy = hoyMadrid(), max = Number(env.MAX_DIA || 20);
  const kTotal = `total:${hoy}`, kEmail = `email:${hoy}:${(await sha256(email)).slice(0, 32)}`;
  const [t, e] = await Promise.all([env.RESERVAS_KV.get(kTotal), env.RESERVAS_KV.get(kEmail)]);
  if (Number(t || 0) >= max || Number(e || 0) >= 2) return false;
  await Promise.all([env.RESERVAS_KV.put(kTotal, String(Number(t || 0) + 1), { expirationTtl: 172800 }), env.RESERVAS_KV.put(kEmail, String(Number(e || 0) + 1), { expirationTtl: 172800 })]);
  return true;
}

export function ics(dia, hora) {
  const [hh, mm] = hora.split(':').map(Number), ini = dia.replace(/-/g, '') + 'T' + String(hh).padStart(2, '0') + String(mm).padStart(2, '0') + '00';
  const finMin = hh * 60 + mm + 30, fin = dia.replace(/-/g, '') + 'T' + String(Math.floor(finMin / 60)).padStart(2, '0') + String(finMin % 60).padStart(2, '0') + '00';
  const ahora = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Propuesta AFCademIA//ES', 'METHOD:PUBLISH',
    'BEGIN:VTIMEZONE', 'TZID:Europe/Madrid',
    'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST', 'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
    'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET', 'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD', 'END:VTIMEZONE',
    'BEGIN:VEVENT', `UID:${crypto.randomUUID()}@propuesta-afcademia`, `DTSTAMP:${ahora}`, `DTSTART;TZID=Europe/Madrid:${ini}`, `DTEND;TZID=Europe/Madrid:${fin}`,
    'SUMMARY:Clase gratuita de AFCademIA (demo)', 'DESCRIPTION:Demo de automatización para despachos de administración de fincas (30 minutos).',
    'BEGIN:VALARM', 'TRIGGER:-PT1H', 'ACTION:DISPLAY', 'DESCRIPTION:Clase gratuita de AFCademIA', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}

export function correoUsuario(d) {
  const cuando = `${fechaLarga(d.dia)} a las ${d.hora}`;
  const asunto = `Tu clase gratuita es el ${cuando}`;
  const texto = `Hola, ${d.nombre}:\n\nYa tienes tu plaza en la clase gratuita de AFCademIA: ${cuando}, 30 minutos por videollamada.\n\nPara aprovecharla, piensa en la tarea que más tiempo os quita cada semana en el despacho. La usaremos de ejemplo.\n\nTe adjuntamos el archivo para añadirla a tu calendario.\n\n—\nEste correo es parte de una demostración preparada por Carlos Díaz para AFCademIA. No es una reserva real. Si lo has recibido por error, responde a este correo y borramos tus datos.`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#15202B;max-width:560px">
<p style="font-size:22px;font-weight:bold;margin:0 0 16px">AFCadem<span style="color:#17795E">IA</span></p>
<p>Hola, ${esc(d.nombre)}:</p>
<p>Ya tienes tu plaza en la clase gratuita de AFCademIA: <b>${esc(cuando)}</b>, 30 minutos por videollamada.</p>
<p>Para aprovecharla, piensa en la tarea que más tiempo os quita cada semana en el despacho. La usaremos de ejemplo.</p>
<p>Te adjuntamos el archivo para añadirla a tu calendario.</p>
<hr style="border:0;border-top:1px solid #D6DDE3;margin:24px 0">
<p style="font-size:13px;color:#4A5866">Este correo es parte de una demostración preparada por Carlos Díaz para AFCademIA. No es una reserva real. Si lo has recibido por error, responde a este correo y borramos tus datos.</p></div>`;
  return { asunto, texto, html };
}
export function correoAviso(d) {
  const cuando = `${fechaLarga(d.dia)} a las ${d.hora}`;
  return { asunto: `Nueva reserva de demo: ${d.nombre}, ${cuando}`, texto: `Nueva reserva en la demo de AFCademIA\n\nNombre: ${d.nombre}\nEmail: ${d.email}\nTeléfono: ${d.tel || '—'}\nComunidades: ${d.comunidades}\nClase: ${cuando}\n` };
}

async function enviar(env, msg) {
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(msg) });
  if (!r.ok) throw new Error('resend ' + r.status);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/reserva') return new Response('No encontrado', { status: 404 });
    if (request.headers.get('Origin') !== env.ALLOWED_ORIGIN) return new Response('Origen no permitido', { status: 403 });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env) });
    if (request.method !== 'POST') return json(env, 405, { error: 'metodo' });
    if (!(request.headers.get('Content-Type') || '').startsWith('application/json')) return json(env, 415, { error: 'formato' });
    if (Number(request.headers.get('Content-Length') || 0) > MAX_BYTES) return json(env, 413, { error: 'tamano' });
    const cuerpo = await request.text();
    if (cuerpo.length > MAX_BYTES) return json(env, 413, { error: 'tamano' });
    let b; try { b = JSON.parse(cuerpo); } catch (e) { return json(env, 400, { error: 'formato' }); }
    const v = validar(b);
    if (!v.ok) return json(env, v.error === 'verificacion' ? 403 : 400, { error: v.error });
    if (!await verificarTurnstile(env, v.datos.turnstile, request.headers.get('CF-Connecting-IP'))) return json(env, 403, { error: 'verificacion' });
    if (!await dentroDelLimite(env, v.datos.email)) return json(env, 429, { error: 'limite' });
    const d = v.datos, u = correoUsuario(d), a = correoAviso(d);
    try {
      await enviar(env, { from: env.FROM_EMAIL, to: [d.email], reply_to: env.NOTIFY_TO, subject: u.asunto, text: u.texto, html: u.html,
        attachments: [{ filename: 'clase-afcademia.ics', content: btoa(unescape(encodeURIComponent(ics(d.dia, d.hora)))) }] });
      await enviar(env, { from: env.FROM_EMAIL, to: [env.NOTIFY_TO], reply_to: d.email, subject: a.asunto, text: a.texto });
    } catch (e) { return json(env, 502, { error: 'correo' }); }
    return json(env, 200, { ok: true });
  }
};
