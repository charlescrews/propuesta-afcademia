# Propuesta de embudo para AFCademIA

Landing de la clase gratuita con reserva en dos pasos (datos → día y hora), confirmación con archivo de calendario y correo de confirmación de verdad, más una página con la propuesta completa (recorrido, correos, puesta en marcha, medición y mejoras rápidas).

Preparada por Carlos Díaz como demostración. No es la web de AFCademIA y las reservas no le llegan.

## Qué hay

| Carpeta | Qué es |
|---|---|
| `site/` | La web (HTML, CSS y JavaScript, sin dependencias). Se publica en GitHub Pages. |
| `worker/` | El servidor de reservas (Cloudflare Worker). Recibe la reserva, la comprueba y envía los correos con Resend. |
| `comprobar.py` | Comprueba que no queda nada sin rellenar. GitHub Actions lo ejecuta antes de publicar. |

La web funciona en dos modos:

- **Modo propuesta** (`ENVIO = null` en `site/reserva.js`): todo funciona en el navegador, pero no se envía nada.
- **Modo real** (`ENVIO` y `TURNSTILE_SITEKEY` rellenos): la reserva va al servidor, que envía la confirmación a quien reserva (con el calendario adjunto) y un aviso a Carlos.

## Seguridad

- El servidor solo acepta peticiones desde `https://charlescrews.github.io` y con la comprobación anti-robots de Cloudflare Turnstile verificada en el servidor (si Turnstile no responde, se rechaza).
- Valida otra vez todos los datos: un solo email, días laborables en las próximas semanas, horas de la lista, consentimiento marcado, campo trampa para robots y tamaño máximo.
- Límite de 20 reservas al día en total y 2 al día por email, para que nadie use la demo para mandar correos a otras personas.
- No guarda los datos de las reservas: solo un contador por día (con el email resumido en una huella, no en claro).
- El nombre se escapa en el correo; la web pinta todo como texto.
- Secretos solo en Cloudflare (`wrangler secret put`) o en `worker/.dev.vars` en local, que no se sube (`.gitignore`).
- Cada protección tiene su prueba (`cd worker && npm test`), y la prueba falla si se quita la protección.

## Puesta en marcha (una vez, unos 30 minutos)

Hace falta un dominio tuyo para enviar correos a otras personas: Resend solo deja enviar a tu propio email desde su dominio de pruebas.

### 1. Resend (envío de correos)

1. Crea una cuenta gratuita en resend.com.
2. En **Domains → Add domain**, añade tu dominio (mejor un subdominio, p. ej. `reservas.tudominio.es`) y crea en tu proveedor de dominio los registros DNS que te indica. Espera a que salga **Verified**.
3. En **API Keys**, crea una clave con permiso de envío («Sending access») y guárdala.

### 2. Cloudflare Turnstile (anti-robots)

1. Crea una cuenta gratuita en cloudflare.com.
2. En **Turnstile → Add widget**: nombre «Propuesta AFCademIA», dominio `charlescrews.github.io`, modo **Managed**.
3. Apunta la **clave del sitio** (pública) y la **clave secreta**.

### 3. El servidor

```bash
cd worker
npx wrangler login
npx wrangler kv namespace create RESERVAS_KV     # copia el id que devuelve en wrangler.toml
```

En `worker/wrangler.toml`, cambia `FROM_EMAIL` por tu remitente (p. ej. `"Demo AFCademIA <hola@reservas.tudominio.es>"`) y el `id` del KV. Después:

```bash
npx wrangler secret put TURNSTILE_SECRET   # la clave secreta de Turnstile
npx wrangler secret put RESEND_API_KEY     # la clave de Resend
npx wrangler secret put NOTIFY_TO          # tu email, donde te llegan los avisos
npm test                                   # pruebas del servidor
python3 ../comprobar.py --worker
npx wrangler deploy
```

Al desplegar te da la dirección, del tipo `https://reservas-afcademia.TU-SUBDOMINIO.workers.dev`.

### 4. La web

1. En `site/reserva.js`: `ENVIO = 'https://reservas-afcademia.TU-SUBDOMINIO.workers.dev/reserva'` y `TURNSTILE_SITEKEY = 'la clave del sitio'`.
2. En `site/propuesta/index.html`: tu email de contacto donde pone `[CONFIRMAR: email de contacto]`.
3. `python3 comprobar.py` tiene que decir «Todo listo para publicar».
4. Sube los cambios (`git add . && git commit -m "Demo con reservas reales" && git push`).
5. Haz una reserva con tu propio email desde el móvil: te tienen que llegar la confirmación con el calendario y el aviso.

### Publicar la web en GitHub Pages (la primera vez)

En el repositorio: **Settings → Pages → Source: GitHub Actions**. Cada cambio en `site/` se publica solo con el flujo «Publicar la propuesta», que primero ejecuta `comprobar.py`.

Verla en local: `python3 -m http.server 8080 -d site` y abrir http://localhost:8080
