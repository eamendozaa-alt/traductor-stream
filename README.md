# traductor-stream

Frontend de **Traductor EyC** (PWA de traducción en tiempo real para Alianza CNC).

- `index.html` — app completa (HTML + CSS + JS).
- `manifest.json` — manifiesto de la PWA.
- Backend: Workers de Cloudflare `traductor-eyc` y `traductor-eyc-stream` (no están en este repo).

## Correr en local
Windows: doble clic en `iniciar-local.bat` (usa Python o Node.js) y se abre `http://localhost:8080`.
Cualquier sistema: `python3 -m http.server 8080` dentro de esta carpeta y abrir `http://localhost:8080`.
Hay que usar `localhost` (no abrir el archivo con doble clic): el micrófono lo exige.
La app local usa los Workers reales de Cloudflare (tienen CORS abierto).

## Publicar
Cloudflare Pages conectado a este repo: cada push a `main` se publica solo
(sin comando de compilación, directorio de salida `/`).

## Cambios
Sube `APP_VERSION` en `index.html` en cada publicación: así las apps abiertas
muestran el aviso "Nueva versión disponible".

## Backend (`workers/`)
Copias de referencia del código desplegado en Cloudflare (exportadas el 2026-12-01).
Editar aquí **no** actualiza el Worker: hay que desplegarlo (wrangler o panel de Cloudflare).

- `workers/traductor-eyc/worker.js` — salas (KV `SALAS`), `/transcribir` y `/tts` (Deepgram), `/traducir` (Claude).
- `workers/traductor-eyc-stream/index.js` — streaming por WebSocket (Durable Object `SalaStream`).
- Secrets requeridos en ambos: `DEEPGRAM_API_KEY`, `ANTHROPIC_API_KEY`.

## Pendiente de seguridad
Los Workers no exigen autenticación y tienen CORS abierto (`*`): cualquiera que conozca
su URL puede llamar `/traducir`, `/tts` o `/transcribir` y gastar créditos de Anthropic/Deepgram.
Al agregar el login, validar la sesión o un token **en los Workers**, no solo en la pantalla.
