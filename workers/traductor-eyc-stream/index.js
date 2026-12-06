// Copia de referencia exportada de Cloudflare (Worker "traductor-eyc-stream", stream-1.14.0).
// Es la versión empaquetada (bundle); incluye el Durable Object SalaStream.
// Bindings requeridos: SALA_STREAM (Durable Object), secrets DEEPGRAM_API_KEY y ANTHROPIC_API_KEY.
var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });
var CORS_SALA = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization"
};

// index.js
var LANGS_BCP = {
  es: "es",
  en: "en",
  pt: "pt",
  fr: "fr",
  de: "de",
  it: "it",
  zh: "zh",
  ja: "ja",
  ko: "ko",
  ru: "ru",
  ar: "ar"
};
var LANG_FLAGS = {
  es: "\u{1F1EA}\u{1F1F8}",
  en: "\u{1F1FA}\u{1F1F8}",
  pt: "\u{1F1E7}\u{1F1F7}",
  fr: "\u{1F1EB}\u{1F1F7}",
  de: "\u{1F1E9}\u{1F1EA}",
  it: "\u{1F1EE}\u{1F1F9}",
  zh: "\u{1F1E8}\u{1F1F3}",
  ja: "\u{1F1EF}\u{1F1F5}",
  ko: "\u{1F1F0}\u{1F1F7}",
  ru: "\u{1F1F7}\u{1F1FA}",
  ar: "\u{1F1F8}\u{1F1E6}"
};
var VOCAB_BIBLICO = [
  "Jehov\xE1",
  "Yahv\xE9",
  "Elohim",
  "Mes\xEDas",
  "Jesucristo",
  "Zofar",
  "Eli\xFA",
  "Bildad",
  "Elifaz",
  "Job",
  "Satan\xE1s",
  "Salom\xF3n",
  "Eclesiast\xE9s",
  "Proverbios",
  "misericordia",
  "santidad",
  "pacto",
  "tribulaci\xF3n",
  "redenci\xF3n",
  "salvaci\xF3n",
  "gracia",
  "arrepentimiento",
  "resurrecci\xF3n",
  "evangelio",
  "legalismo",
  "grabaci\xF3n",
  "licenciado",
  "congregaci\xF3n",
  "predicaci\xF3n"
];
var SalaStream = class {
  static {
    __name(this, "SalaStream");
  }
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.clientes = /* @__PURE__ */ new Map();
    this.sesiones = /* @__PURE__ */ new Map();
    this.cerrada = false;
    state.blockConcurrencyWhile(async () => {
      this.cerrada = (await state.storage.get("cerrada")) === true;
    });
  }
  async fetch(request) {
    if (request.headers.get("Upgrade") !== "websocket") {
      return this.fetchControl(request);
    }
    const url = new URL(request.url);
    const rol = url.searchParams.get("rol") || "oyente";
    // Una sala cerrada bloquea a oyentes/participantes, pero el orador puede
    // volver a entrar (p.ej. para usar "Eliminar sala" o por un corte de red).
    if (this.cerrada && rol !== "orador") {
      return new Response("Esta sala fue cerrada por el orador", { status: 403 });
    }
    const nombre = url.searchParams.get("nombre") || "Usuario";
    const lang = url.searchParams.get("lang") || "es";
    const vozGenero = url.searchParams.get("vozGenero") || "femenina";
    const clientId = url.searchParams.get("clientId") || "";
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    const wsId = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    this.clientes.set(wsId, { ws: server, nombre, rol, lang, vozGenero, clientId });
    this.broadcastInfo();
    server.addEventListener("message", async (evt) => {
      if (evt.data instanceof ArrayBuffer) {
        await this.handleAudioData(evt.data, wsId);
      } else if (typeof evt.data === "string") {
        try {
          const data = JSON.parse(evt.data);
          await this.handleClientMessage(wsId, data);
        } catch (e) {
        }
      } else if (evt.data instanceof Blob) {
        const buf = await evt.data.arrayBuffer();
        await this.handleAudioData(buf, wsId);
      }
    });
    server.addEventListener("close", () => {
      this.clientes.delete(wsId);
      this.cerrarSesion(wsId);
      this.broadcastInfo();
    });
    server.addEventListener("error", () => {
      this.clientes.delete(wsId);
    });
    return new Response(null, { status: 101, webSocket: client });
  }
  async handleClientMessage(wsId, data) {
    const cliente = this.clientes.get(wsId);
    if (!cliente) return;
    if (data.tipo === "iniciar_stream") {
      const lang = data.lang || cliente.lang || "es";
      cliente.lang = lang;
      if (data.vozGenero) cliente.vozGenero = data.vozGenero;
      if (data.langDestino) cliente.langDestino = data.langDestino;
      if (data.rol) cliente.rol = data.rol;
      this.clientes.set(wsId, cliente);
      console.log(`[INICIAR_STREAM] nombre=${cliente.nombre} lang=${lang} vozGenero=${cliente.vozGenero}`);
      await this.iniciarSesion(wsId, lang, cliente.nombre, cliente.clientId);
    } else if (data.tipo === "detener_stream") {
      this.cerrarSesion(wsId);
    } else if (data.tipo === "fin_habla") {
      const sesion = this.sesiones.get(wsId);
      if (sesion?.acumulador?.trim()) {
        const texto = sesion.acumulador.trim();
        sesion.acumulador = "";
        await this.traducirYBroadcastDesde(texto, wsId);
      }
      this.cerrarSesion(wsId);
    } else if (data.tipo === "heartbeat") {
      cliente.lang = data.lang || cliente.lang;
      if (data.vozGenero) cliente.vozGenero = data.vozGenero;
      this.clientes.set(wsId, cliente);
      this.broadcastInfo();
    }
  }
  async fetchControl(request) {
    if (request.method === "GET") {
      return new Response(JSON.stringify({ cerrada: this.cerrada, participantes: this.clientes.size }), {
        headers: { ...CORS_SALA, "Content-Type": "application/json" }
      });
    }
    if (request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      if (body.rol !== "orador") {
        return new Response(JSON.stringify({ ok: false, error: "Solo el orador puede cerrar la sala" }), {
          status: 403,
          headers: { ...CORS_SALA, "Content-Type": "application/json" }
        });
      }
      if (body.accion === "cerrar" || body.accion === "eliminar") {
        await this.cerrarSala(body.mensaje, body.accion === "eliminar");
        return new Response(JSON.stringify({ ok: true }), {
          headers: { ...CORS_SALA, "Content-Type": "application/json" }
        });
      }
    }
    return new Response("Se requiere WebSocket", { status: 426, headers: CORS_SALA });
  }
  // Cierra la sala para todos: corta todas las conexiones en vivo y, si reabrir=true
  // (botón "Eliminar sala"), además libera el código para que pueda usarse de nuevo
  // como una sala nueva. No borra el historial guardado en KV: ese expira solo (TTL de 4h).
  async cerrarSala(mensaje, reabrir) {
    this.broadcast({ tipo: "sala_cerrada", mensaje: mensaje || "El orador cerró la sala." });
    for (const [wsId] of [...this.clientes]) {
      const cliente = this.clientes.get(wsId);
      try { cliente?.ws.close(1000, "Sala cerrada"); } catch {}
      this.cerrarSesion(wsId);
    }
    this.clientes.clear();
    this.sesiones.clear();
    if (reabrir) {
      this.cerrada = false;
      await this.state.storage.deleteAll();
    } else {
      this.cerrada = true;
      await this.state.storage.put("cerrada", true);
    }
  }
  async handleAudioData(audioData, wsId) {
    const sesion = this.sesiones.get(wsId);
    if (sesion?.deepgramWS?.readyState === WebSocket.OPEN) {
      sesion.deepgramWS.send(audioData);
    } else {
      console.log(`[AUDIO] wsId=${wsId} sin sesion o Deepgram cerrado. sesion=${!!sesion} dgState=${sesion?.deepgramWS?.readyState}`);
    }
  }
  async iniciarSesion(wsId, lang, nombre, clientId) {
    this.cerrarSesion(wsId);
    const dg = await this.crearDeepgramWS(wsId, lang, nombre);
    const keepaliveInterval = setInterval(() => {
      const sesion = this.sesiones.get(wsId);
      if (!sesion) {
        clearInterval(keepaliveInterval);
        return;
      }
      if (sesion.deepgramWS?.readyState === WebSocket.OPEN) {
        sesion.deepgramWS.send(JSON.stringify({ type: "KeepAlive" }));
      }
    }, 8e3);
    this.sesiones.set(wsId, {
      deepgramWS: dg,
      lang,
      nombre,
      clientId: clientId || this.clientes.get(wsId)?.clientId || "",
      vozGenero: this.clientes.get(wsId)?.vozGenero || "femenina",
      acumulador: "",
      contextoPrevio: "",
      keepaliveInterval,
      dgReintentos: 0
    });
  }
  cerrarSesion(wsId) {
    const sesion = this.sesiones.get(wsId);
    if (sesion) {
      if (sesion.keepaliveInterval) clearInterval(sesion.keepaliveInterval);
      if (sesion.silencioTimer) clearTimeout(sesion.silencioTimer);
      if (sesion.deepgramWS) {
        try {
          sesion.deepgramWS.close();
        } catch {
        }
      }
    }
    this.sesiones.delete(wsId);
  }
  async crearDeepgramWS(wsId, lang, nombre) {
    const langCode = LANGS_BCP[lang] || "es";
    // nova-3 + keyterm: reemplaza al viejo nova-2 + keywords, mejor precisión
    // y vocabulario personalizado (hasta 90% más de reconocimiento de términos clave)
    const params = new URLSearchParams({
      model: "nova-3",
      language: langCode,
      punctuate: "true",
      smart_format: "true",
      interim_results: "true",
      utterance_end_ms: "1500",
      vad_events: "true",
      encoding: "linear16",
      sample_rate: "16000",
    });
    for (const termino of VOCAB_BIBLICO) params.append("keyterm", termino);
    const dgUrl = `wss://api.deepgram.com/v1/listen?${params}`;
    const dg = new WebSocket(dgUrl, ["token", this.env.DEEPGRAM_API_KEY]);
    dg.addEventListener("open", () => {
      const sesionOk = this.sesiones.get(wsId);
      if (sesionOk) sesionOk.dgReintentos = 0;
      this.broadcast({ tipo: "stream_activo", mensaje: "\u{1F399}️ Streaming en vivo" });
    });
    dg.addEventListener("message", async (evt) => {
      try {
        const result = JSON.parse(evt.data);
        if (result?.channel?.alternatives?.[0]?.transcript) {
          console.log(`[DEEPGRAM] transcript="${result.channel.alternatives[0].transcript}" is_final=${result.is_final}`);
        }
        await this.procesarResultado(result, wsId, lang, nombre);
      } catch (e) {
      }
    });
    // Si Deepgram se cierra solo (blip de red, timeout, etc.) reintenta con backoff
    // progresivo. Antes se reintentaba cada 200ms para siempre y, si el problema era
    // persistente, el orador se quedaba "congelado" sin ningún aviso. Ahora, tras varios
    // intentos fallidos, se avisa explícitamente en vez de fallar en silencio.
    dg.addEventListener("close", (evt) => {
      console.log(`[DEEPGRAM] cerrado wsId=${wsId} code=${evt?.code} reason=${evt?.reason} — reconectando`);
      const sesion = this.sesiones.get(wsId);
      if (!sesion || sesion.deepgramWS !== dg) return;
      const intento = sesion.dgReintentos = (sesion.dgReintentos || 0) + 1;
      if (intento > 10) {
        console.log(`[DEEPGRAM] demasiados reintentos wsId=${wsId}, abandonando`);
        this.broadcast({ tipo: "error", mensaje: "Se perdió la conexión con el reconocimiento de voz. Detén el streaming y actívalo de nuevo." });
        return;
      }
      const espera = Math.min(200 * 2 ** (intento - 1), 10000);
      setTimeout(async () => {
        const sesionAhora = this.sesiones.get(wsId);
        if (sesionAhora && sesionAhora.deepgramWS === dg) {
          try {
            const nuevoDg = await this.crearDeepgramWS(wsId, lang, nombre);
            sesionAhora.deepgramWS = nuevoDg;
          } catch (e) {
            console.log(`[DEEPGRAM] fallo al reconectar wsId=${wsId}: ${e.message}`);
          }
        }
      }, espera);
    });
    dg.addEventListener("error", (evt) => {
      console.log(`[DEEPGRAM] error wsId=${wsId}: ${evt?.message || "sin detalle"}`);
    });
    return dg;
  }
  async procesarResultado(result, wsId, lang, nombre) {
    const channel = result?.channel;
    if (!channel) return;
    const alt = channel.alternatives?.[0];
    if (!alt?.transcript) return;
    const texto = alt.transcript.trim();
    if (!texto) return;
    const esFinal = result.is_final === true;
    if (!esFinal) {
      const clientId = this.clientes.get(wsId)?.clientId || "";
      this.broadcast({ tipo: "transcripcion_parcial", texto, nombre, clientId, lang });
      return;
    }
    const sesion = this.sesiones.get(wsId);
    if (!sesion) return;
    sesion.acumulador = (sesion.acumulador ? sesion.acumulador + " " : "") + texto;
    if (sesion.silencioTimer) {
      clearTimeout(sesion.silencioTimer);
      sesion.silencioTimer = null;
    }
    if (sesion.acumulador.length > 300) {
      const textoFinal = sesion.acumulador.trim();
      sesion.acumulador = "";
      if (textoFinal) await this.traducirYBroadcastDesde(textoFinal, wsId);
      return;
    }
    // Deepgram ya detectó fin de habla (VAD) — traducir ya, sin esperar el timer de respaldo
    if (result.speech_final === true) {
      const textoFinal = sesion.acumulador.trim();
      sesion.acumulador = "";
      if (textoFinal) await this.traducirYBroadcastDesde(textoFinal, wsId);
      return;
    }
    // Respaldo corto por si speech_final no llega (antes 1500ms)
    sesion.silencioTimer = setTimeout(async () => {
      sesion.silencioTimer = null;
      const textoFinal = sesion.acumulador?.trim();
      if (textoFinal) {
        sesion.acumulador = "";
        await this.traducirYBroadcastDesde(textoFinal, wsId);
      }
    }, 700);
  }
  async traducirYBroadcastDesde(texto, wsId) {
    const sesion = this.sesiones.get(wsId);
    const cliente = this.clientes.get(wsId);
    const langOrigen = sesion?.lang || "es";
    const nombreHablante = sesion?.nombre || "Usuario";
    const clientIdHablante = sesion?.clientId || cliente?.clientId || "";
    const vozGenero = sesion?.vozGenero || cliente?.vozGenero || "femenina";
    const contextoPrevio = sesion?.contextoPrevio || "";
    const msgId = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const idiomasDestino = /* @__PURE__ */ new Set();
    for (const [id, c] of this.clientes) {
      if (id !== wsId && c.lang && c.lang !== langOrigen) {
        idiomasDestino.add(c.lang);
      }
    }
    if (idiomasDestino.size === 0) {
      // Nadie más conectado con un idioma distinto (p.ej. Conversación cara a cara,
      // un solo cliente real): usa el destino que ese cliente pidió explícitamente
      // en vez de asumir siempre español/inglés.
      idiomasDestino.add(cliente?.langDestino || (langOrigen === "es" ? "en" : "es"));
    }
    if (sesion) sesion.contextoPrevio = texto.slice(-200);
    try {
      const traducciones = await Promise.all(
        [...idiomasDestino].map(async (idioma) => {
          const t = await traducirConClaudeStream(texto, langOrigen, idioma, this.env, contextoPrevio, (parcial) => {
            this.broadcast({
              tipo: "traduccion_parcial",
              id: msgId,
              nombre: nombreHablante,
              clientId: clientIdHablante,
              langOrigen,
              original: texto,
              idioma,
              texto: parcial
            });
          });
          return [idioma, t];
        })
      );
      const msg = {
        tipo: "traduccion",
        id: msgId,
        nombre: nombreHablante,
        clientId: clientIdHablante,
        langOrigen,
        original: texto,
        traducciones: Object.fromEntries(traducciones),
        vozGenero,
        hora: (/* @__PURE__ */ new Date()).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: true }),
        ts: Date.now()
      };
      console.log(`[BROADCAST] "${texto.slice(0, 60)}" vozGenero=${vozGenero}`);
      this.broadcast(msg);
    } catch (e) {
      this.broadcast({ tipo: "error", mensaje: "No se pudo traducir un fragmento: " + e.message });
    }
  }
  broadcast(msg) {
    const data = JSON.stringify(msg);
    for (const [, c] of this.clientes) {
      if (c.ws.readyState === WebSocket.OPEN) {
        try {
          c.ws.send(data);
        } catch {
        }
      }
    }
  }
  broadcastInfo() {
    const participantes = this.clientes.size;
    const porLang = {};
    const personas = [];
    for (const [, c] of this.clientes) {
      if (c.lang) porLang[c.lang] = (porLang[c.lang] || 0) + 1;
      personas.push({ nombre: c.nombre, rol: c.rol, lang: c.lang, flag: LANG_FLAGS[c.lang] || "\u{1F310}" });
    }
    const resumen = Object.entries(porLang).map(([lang, n]) => ({
      lang,
      n,
      flag: LANG_FLAGS[lang] || "\u{1F310}"
    }));
    this.broadcast({ tipo: "sala", participantes, resumen, personas });
  }
};
var index_default = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization"
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (url.pathname.startsWith("/stream/")) {
      const codigo = url.pathname.split("/stream/")[1]?.toUpperCase();
      if (!codigo || codigo.length !== 4) return new Response("C\xF3digo inv\xE1lido", { status: 400 });
      const id = env.SALA_STREAM.idFromName(codigo);
      const sala = env.SALA_STREAM.get(id);
      return sala.fetch(request);
    }
    if (url.pathname === "/traducir" && request.method === "POST")
      return handleTraducir(request, env, cors);
    if (url.pathname === "/ping")
      return new Response(JSON.stringify({ ok: true, version: "stream-1.14.0" }), {
        headers: { ...cors, "Content-Type": "application/json" }
      });
    if (url.pathname === "/diag-deepgram") {
      // Diagnóstico puntual: confirma si la API key de Deepgram configurada en este
      // Worker es válida, sin exponerla. Útil cuando el streaming se queda "congelado"
      // sin ningún mensaje de error visible en la app.
      try {
        const r = await fetch("https://api.deepgram.com/v1/projects", {
          headers: { Authorization: `Token ${env.DEEPGRAM_API_KEY}` }
        });
        const cuerpo = await r.text();
        return new Response(JSON.stringify({ ok: r.ok, status: r.status, cuerpo: cuerpo.slice(0, 300) }), {
          headers: { ...cors, "Content-Type": "application/json" }
        });
      } catch (e) {
        return new Response(JSON.stringify({ ok: false, error: e.message }), {
          headers: { ...cors, "Content-Type": "application/json" }
        });
      }
    }
    return new Response("Traductor EyC Streaming activo", { headers: cors });
  }
};
async function handleTraducir(request, env, cors) {
  try {
    const { texto, idiomaOrigen, idiomasDestino, contextoPrevio } = await request.json();
    if (!texto || !idiomasDestino?.length) return jsonError("Faltan par\xE1metros", 400, cors);
    const traducciones = await Promise.all(
      idiomasDestino.map(async (idioma) => {
        const t = await traducirConClaude(texto, idiomaOrigen, idioma, env, contextoPrevio);
        return [idioma, t];
      })
    );
    return new Response(JSON.stringify({
      traducciones: Object.fromEntries(traducciones),
      original: texto
    }), { headers: { ...cors, "Content-Type": "application/json" } });
  } catch (e) {
    return jsonError("Error: " + e.message, 500, cors);
  }
}
__name(handleTraducir, "handleTraducir");

const NOMBRES_IDIOMA = {
  es: "Espa\xF1ol", en: "English", pt: "Portugu\xEAs", fr: "Fran\xE7ais",
  de: "Deutsch", it: "Italiano", zh: "Chino", ja: "Japon\xE9s",
  ko: "Coreano", ru: "Ruso", ar: "\xC1rabe"
};

const REGLAS_SISTEMA = `Eres un int\xE9rprete simult\xE1neo profesional para predicaciones evang\xE9licas.

REGLAS:
1. Traduce de forma FIEL y NATURAL — como hablar\xEDa un predicador nativo en el idioma destino.
2. Conserva el SENTIDO exacto pero usa gram\xE1tica natural del idioma destino.
3. T\xE9rminos b\xEDblicos exactos: Se\xF1or→Lord, Jehov\xE1→Jehovah, pueblo escogido→chosen people, misericordia→mercy, santidad→holiness, gracia→grace, apartado→set apart.
4. Porcentajes: siempre usa "%" no "per 100" ni "percent 100".
5. Si la frase est\xE1 incompleta, trad\xFAcela tal como est\xE1 sin completar ni agregar.
6. DEVUELVE \xDANICAMENTE la traducci\xF3n. Sin notas, sin asteriscos, sin explicaciones.`;

function construirMensajeUsuario(texto, origen, destino, contextoPrevio) {
  const N = NOMBRES_IDIOMA;
  let msg = `Traduce del ${N[origen] || origen} al ${N[destino] || destino}.`;
  if (contextoPrevio) msg += `
Contexto de la frase anterior (NO la traduzcas, solo \xFAsala para mantener coherencia): ${contextoPrevio}`;
  msg += `

Texto: ${texto}`;
  return msg;
}
__name(construirMensajeUsuario, "construirMensajeUsuario");

async function traducirConClaude(texto, origen, destino, env, contextoPrevio) {
  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), 6e3);
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01"
    },
    signal: ctrl.signal,
    body: JSON.stringify({
      model: "claude-sonnet-4-6",
      max_tokens: 400,
      system: [{ type: "text", text: REGLAS_SISTEMA, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: construirMensajeUsuario(texto, origen, destino, contextoPrevio) }]
    })
  });
  clearTimeout(timeout);
  if (!res.ok) throw new Error("Claude " + res.status);
  const data = await res.json();
  return data.content?.[0]?.text?.trim() || "";
}
__name(traducirConClaude, "traducirConClaude");

async function traducirConClaudeStream(texto, origen, destino, env, contextoPrevio, onPartial) {
  const ctrl = new AbortController();
  // El timeout cubre la conexión Y la lectura del stream completo (no solo la llegada de headers)
  const timeout = setTimeout(() => ctrl.abort(), 10e3);
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01"
      },
      signal: ctrl.signal,
      body: JSON.stringify({
        model: "claude-sonnet-4-6",
        max_tokens: 400,
        stream: true,
        system: [{ type: "text", text: REGLAS_SISTEMA, cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content: construirMensajeUsuario(texto, origen, destino, contextoPrevio) }]
      })
    });
    if (!res.ok || !res.body) throw new Error("Claude " + res.status);

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let acumulado = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lineas = buffer.split("\n");
      buffer = lineas.pop() || "";
      for (const linea of lineas) {
        if (!linea.startsWith("data: ")) continue;
        const payload = linea.slice(6).trim();
        if (!payload || payload === "[DONE]") continue;
        try {
          const evt = JSON.parse(payload);
          if (evt.type === "content_block_delta" && evt.delta?.type === "text_delta") {
            acumulado += evt.delta.text;
            if (onPartial) onPartial(acumulado);
          }
        } catch {}
      }
    }
    return acumulado.trim();
  } finally {
    clearTimeout(timeout);
  }
}
__name(traducirConClaudeStream, "traducirConClaudeStream");
function jsonError(msg, status, cors) {
  return new Response(JSON.stringify({ error: msg }), {
    status,
    headers: { ...cors, "Content-Type": "application/json" }
  });
}
__name(jsonError, "jsonError");
export {
  SalaStream,
  index_default as default
};
