# traductor-stream

Frontend de **Traductor EyC** (PWA de traducción en tiempo real para Alianza CNC).

- `index.html` — app completa (HTML + CSS + JS).
- `manifest.json` — manifiesto de la PWA.
- Backend: Workers de Cloudflare `traductor-eyc` y `traductor-eyc-stream` (no están en este repo).

## Publicar
Cloudflare Pages conectado a este repo: cada push a `main` se publica solo
(sin comando de compilación, directorio de salida `/`).

## Cambios
Sube `APP_VERSION` en `index.html` en cada publicación: así las apps abiertas
muestran el aviso "Nueva versión disponible".
