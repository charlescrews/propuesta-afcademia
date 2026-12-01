"""Comprobaciones antes de publicar. Falla (código 1) si queda algo sin rellenar.

    python3 comprobar.py            # la web (lo ejecuta GitHub Actions antes de publicar)
    python3 comprobar.py --worker   # además, la configuración del servidor antes de desplegarlo
"""
import pathlib
import re
import sys

RAIZ = pathlib.Path(__file__).resolve().parent
CLAVES_PRUEBA = re.compile(r"^[123]x0{10,}")


def comprobar_web():
    fallos = []
    for f in sorted((RAIZ / "site").rglob("*")):
        if f.suffix in {".html", ".js", ".css", ".txt"} and "[CONFIRMAR" in f.read_text(encoding="utf-8"):
            fallos.append(f"{f.relative_to(RAIZ)}: queda un [CONFIRMAR] por rellenar")
    js = (RAIZ / "site" / "reserva.js").read_text(encoding="utf-8")
    envio = re.search(r"var ENVIO = (null|'([^']*)');", js)
    clave = re.search(r"var TURNSTILE_SITEKEY = '([^']*)';", js)
    if not envio or not clave:
        fallos.append("site/reserva.js: no se encuentran ENVIO o TURNSTILE_SITEKEY")
    elif envio.group(1) != "null":
        url = envio.group(2)
        if not url.startswith("https://") or "TU-SUBDOMINIO" in url:
            fallos.append("site/reserva.js: ENVIO tiene que ser la dirección https real del servidor")
        if not clave.group(1) or CLAVES_PRUEBA.match(clave.group(1)):
            fallos.append("site/reserva.js: falta la clave pública real de Turnstile (no la de pruebas)")
    return fallos


def comprobar_worker():
    toml = (RAIZ / "worker" / "wrangler.toml").read_text(encoding="utf-8")
    return [f"worker/wrangler.toml: {linea.strip()}" for linea in toml.splitlines()
            if "CAMBIAR" in linea and not linea.lstrip().startswith("#")]


def main(argv):
    fallos = comprobar_web() + (comprobar_worker() if "--worker" in argv else [])
    for f in fallos:
        print("FALTA  " + f)
    print("Todo listo para publicar." if not fallos else f"{len(fallos)} cosa(s) por arreglar antes de publicar.")
    return 1 if fallos else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
