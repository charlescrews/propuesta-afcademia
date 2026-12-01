# Propuesta de embudo para AFCademIA

Landing de la clase gratuita con reserva en dos pasos (datos → día y hora), confirmación con archivo de calendario y vista del correo de confirmación, más una página con la propuesta completa (recorrido, correos, puesta en marcha, medición y mejoras rápidas).

Preparada por Carlos Díaz como propuesta. No es la web de AFCademIA.

## Cómo está hecha

- HTML, CSS y JavaScript sin dependencias ni servicios de terceros. Fuente Schibsted Grotesk alojada aquí (SIL OFL, licencia en `site/fonts/`).
- Política de seguridad de contenido estricta, sin cookies ni analítica.
- `noindex` y `robots.txt` cerrado: no aparece en buscadores.
- Modo propuesta: los datos del formulario se quedan en el navegador (sessionStorage). Para ponerla en marcha, `ENVIO` en `site/reserva.js` apunta al flujo que recibe la reserva.

## Publicar

1. Crea el repositorio en GitHub y sube todo el contenido de esta carpeta (incluida `.github/`).
2. En **Settings → Pages**, en «Source» elige **GitHub Actions**.
3. Cada cambio en `site/` se publica solo con el flujo «Publicar la propuesta».

Verla en local: `python3 -m http.server 8080 -d site` y abrir http://localhost:8080
