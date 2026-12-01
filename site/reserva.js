/* Reserva de la clase gratuita en dos pasos.
   En la propuesta los datos se quedan en este navegador (sessionStorage) y no se envían.
   Para ponerla en marcha, ENVIO apunta al flujo que recibe la reserva (por ejemplo, un flujo
   de Power Automate con disparador HTTP o la reserva de Microsoft Bookings). */
(function () {
  'use strict';
  var ENVIO = null; // p. ej. 'https://…' cuando AFCademIA tenga el flujo; mientras, modo propuesta
  var HORAS = ['9:30', '12:00', '16:30'];
  var DURACION_MIN = 30;
  // Festivos nacionales y de Andalucía que caen entre semana en los próximos meses
  var FESTIVOS = ['2026-12-08', '2026-12-25', '2027-01-01', '2027-01-06', '2027-03-01', '2027-03-25', '2027-03-26'];
  var SEM = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  var SEM_L = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  var MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  var $ = function (id) { return document.getElementById(id); };
  var estado = cargar() || { datos: null, dia: null, hora: null, hecho: false };

  function guardar() { try { sessionStorage.setItem('afc-reserva', JSON.stringify(estado)); } catch (e) { /* sin almacenamiento: sigue en memoria */ } }
  function cargar() { try { var v = JSON.parse(sessionStorage.getItem('afc-reserva')); return v && typeof v === 'object' ? v : null; } catch (e) { return null; } }
  function iso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function texto(v, n) { return String(v || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n); }

  /* Próximos 8 días laborables, empezando pasado mañana */
  function dias() {
    var out = [], d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + 2);
    while (out.length < 8) {
      var w = d.getDay();
      if (w !== 0 && w !== 6 && FESTIVOS.indexOf(iso(d)) === -1) out.push(new Date(d));
      d.setDate(d.getDate() + 1);
    }
    return out;
  }
  function fechaLarga(isoDia) { var p = isoDia.split('-'), d = new Date(+p[0], +p[1] - 1, +p[2], 12); return SEM_L[d.getDay()] + ' ' + d.getDate() + ' de ' + MES[d.getMonth()]; }

  function mostrar(paso) {
    ['paso1', 'paso2', 'paso3'].forEach(function (id, i) { $(id).hidden = (i + 1) !== paso; });
  }

  /* ---------- Paso 1: validación clara, campo a campo ---------- */
  var reglas = {
    nombre: function (v) { return v.length >= 2 ? '' : 'Escribe tu nombre.'; },
    email: function (v) { return /^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]{2,}$/.test(v) ? '' : 'Escribe un email válido, por ejemplo nombre@despacho.es.'; },
    tel: function (v) { return !v || /^[+\d][\d\s]{8,16}$/.test(v) ? '' : 'Revisa el teléfono: solo números, con o sin prefijo.'; },
    comunidades: function (v) { return v ? '' : 'Elige cuántas comunidades gestionáis.'; },
    acepto: function (_, el) { return el.checked ? '' : 'Para reservar tienes que aceptar el uso de tus datos.'; }
  };
  function validar(nombre) {
    var el = $(nombre), v = el.type === 'checkbox' ? '' : texto(el.value, 120), msg = reglas[nombre](v, el);
    $('e-' + nombre).textContent = msg;
    if (msg) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid');
    return msg;
  }
  /* Se valida al pulsar Continuar y, a partir de ahí, mientras se corrige: así nada se mueve al pasar de un campo a otro */
  Object.keys(reglas).forEach(function (n) {
    ['input', 'change'].forEach(function (ev) { $(n).addEventListener(ev, function () { if ($(n).getAttribute('aria-invalid')) validar(n); }); });
  });
  $('paso1').addEventListener('submit', function (e) {
    e.preventDefault();
    var fallos = Object.keys(reglas).filter(function (n) { return validar(n); });
    var res = $('resumen-error');
    if (fallos.length) {
      res.textContent = fallos.length === 1 ? 'Falta un dato por revisar.' : 'Faltan ' + fallos.length + ' datos por revisar.';
      $(fallos[0]).focus();
      return;
    }
    res.textContent = '';
    estado.datos = { nombre: texto($('nombre').value, 80), email: texto($('email').value, 120), tel: texto($('tel').value, 20), comunidades: texto($('comunidades').value, 30), acepto: true };
    guardar(); pintarHuecos(); mostrar(2); $('t2').focus();
  });

  /* ---------- Paso 2: día y hora ---------- */
  function boton(contenedor, etiqueta, valor, elegido, alPulsar, partes) {
    var b = document.createElement('button');
    b.type = 'button'; b.setAttribute('aria-pressed', String(valor === elegido));
    if (partes) { var s = document.createElement('small'); s.textContent = partes[0]; var n = document.createElement('b'); n.textContent = partes[1]; var m = document.createElement('small'); m.textContent = partes[2]; b.append(s, n, m); b.setAttribute('aria-label', etiqueta); }
    else b.textContent = etiqueta;
    b.addEventListener('click', function () { alPulsar(valor); });
    contenedor.appendChild(b);
  }
  function pintarHuecos() {
    var cd = $('dias'), ch = $('horas'), lista = dias();
    if (!estado.dia || !lista.some(function (d) { return iso(d) === estado.dia; })) estado.dia = null;
    cd.replaceChildren(); ch.replaceChildren();
    lista.forEach(function (d) { boton(cd, fechaLarga(iso(d)), iso(d), estado.dia, elegirDia, [SEM[d.getDay()], String(d.getDate()), MES[d.getMonth()].slice(0, 3)]); });
    HORAS.forEach(function (h) { boton(ch, h, h, estado.hora, elegirHora); });
    $('elegido').textContent = estado.dia && estado.hora ? 'Tu clase: ' + fechaLarga(estado.dia) + ' a las ' + estado.hora + '.' : 'Elige un día y una hora.';
  }
  function elegirDia(v) { estado.dia = v; $('e-hueco').textContent = ''; guardar(); pintarHuecos(); }
  function elegirHora(v) { estado.hora = v; $('e-hueco').textContent = ''; guardar(); pintarHuecos(); }
  $('volver1').addEventListener('click', function () { mostrar(1); $('nombre').focus(); });

  $('confirmar').addEventListener('click', function () {
    if (!estado.dia || !estado.hora) { $('e-hueco').textContent = !estado.dia ? 'Elige un día.' : 'Elige una hora.'; return; }
    var reserva = { datos: estado.datos, dia: estado.dia, hora: estado.hora };
    if (ENVIO) {
      fetch(ENVIO, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(reserva) })
        .then(function (r) { if (!r.ok) throw new Error(); terminar(); })
        .catch(function () { $('e-hueco').textContent = 'No se ha podido reservar. Inténtalo de nuevo o escribe a cursos@afcademia.com.'; });
    } else terminar();
  });

  /* ---------- Paso 3: confirmación, calendario y correo ---------- */
  function terminar() { estado.hecho = true; guardar(); pintarHecho(); mostrar(3); $('t3').focus(); }
  function pintarHecho() {
    var cuando = fechaLarga(estado.dia) + ' a las ' + estado.hora;
    $('confirmacion').textContent = 'Te esperamos el ' + cuando + '. Te llegará la invitación con el enlace de la videollamada a ' + estado.datos.email + '.';
    $('t-correo').textContent = 'Asunto: Tu clase gratuita es el ' + cuando;
    $('c-saludo').textContent = 'Hola, ' + estado.datos.nombre + ':';
    $('c-cuerpo').textContent = 'Ya tienes tu plaza en la clase gratuita de AFCademIA: ' + cuando + ', 30 minutos por videollamada.';
    var a = $('calendario'), url = URL.createObjectURL(new Blob([ics()], { type: 'text/calendar' }));
    if (a.dataset.url) URL.revokeObjectURL(a.dataset.url);
    a.href = url; a.dataset.url = url;
  }
  function ics() {
    var p = estado.dia.split('-'), hm = estado.hora.split(':');
    var ini = new Date(+p[0], +p[1] - 1, +p[2], +hm[0], +hm[1]), fin = new Date(ini.getTime() + DURACION_MIN * 60000);
    var f = function (d) { return iso(d).replace(/-/g, '') + 'T' + String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0') + '00'; };
    var ahora = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Propuesta AFCademIA//ES', 'CALSCALE:GREGORIAN',
      'BEGIN:VTIMEZONE', 'TZID:Europe/Madrid',
      'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST', 'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
      'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET', 'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
      'END:VTIMEZONE',
      'BEGIN:VEVENT', 'UID:' + Date.now() + '@propuesta-afcademia', 'DTSTAMP:' + ahora,
      'DTSTART;TZID=Europe/Madrid:' + f(ini), 'DTEND;TZID=Europe/Madrid:' + f(fin),
      'SUMMARY:Clase gratuita de AFCademIA', 'DESCRIPTION:Demo de automatización para despachos de administración de fincas (30 minutos).',
      'BEGIN:VALARM', 'TRIGGER:-PT1H', 'ACTION:DISPLAY', 'DESCRIPTION:Clase gratuita de AFCademIA', 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  }
  $('cambiar').addEventListener('click', function () { estado.hecho = false; guardar(); pintarHuecos(); mostrar(2); $('t2').focus(); });

  /* Al volver a la página se continúa donde se dejó */
  if (estado.datos) {
    ['nombre', 'email', 'tel', 'comunidades'].forEach(function (n) { $(n).value = estado.datos[n] || ''; });
    $('acepto').checked = estado.datos.acepto === true;
    if (estado.hecho && estado.dia && estado.hora) { pintarHecho(); mostrar(3); }
    else { pintarHuecos(); mostrar(2); }
  }
})();
