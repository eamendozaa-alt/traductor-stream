// ═══════════════════════════════════════════════════════════════
// TRADUCTOR EyC — Cloudflare Worker v3.9.0
// Secrets requeridos: DEEPGRAM_API_KEY, ANTHROPIC_API_KEY
// KV Binding requerido: SALAS
// ═══════════════════════════════════════════════════════════════

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: cors });
    }

    if (url.pathname === "/transcribir" && request.method === "POST")
      return handleTranscribir(request, env, cors);

    if (url.pathname === "/traducir" && request.method === "POST")
      return handleTraducir(request, env, cors);

    if (url.pathname.startsWith("/sala/") && request.method === "POST")
      return handlePublicar(request, env, url, cors);

    if (url.pathname.startsWith("/sala/") && request.method === "GET")
      return handleLeer(request, env, url, cors);

    if (url.pathname === "/tts" && request.method === "POST")
      return handleTTS(request, env, cors);

    if (url.pathname === "/ping")
      return new Response(JSON.stringify({ ok: true, version: "kv-3.9.0" }), {
        headers: { ...cors, "Content-Type": "application/json" }
      });

    return new Response("Traductor EyC v3.4 activo", { headers: cors });
  }
};

// ═══════════════════════════════════════════════════════════════
// MENSAJERÍA VIA KV
// ═══════════════════════════════════════════════════════════════

async function handlePublicar(request, env, url, cors) {
  try {
    const codigo = url.pathname.split("/sala/")[1]?.toUpperCase();
    if (!codigo) return jsonError("Código inválido", 400, cors);

    const msg = await request.json();
    msg.ts = Date.now();

    const key = `sala_${codigo}`;
    let msgs = [];
    try {
      const raw = await env.SALAS.get(key);
      if (raw) msgs = JSON.parse(raw);
    } catch {}

    msg.idx = msg.ts * 1000 + Math.floor(Math.random() * 999);
    msg.id  = `${msg.ts}-${Math.random().toString(36).slice(2,7)}`;
    msgs.push(msg);

    if (msgs.length > 100) msgs = msgs.slice(-100);

    await env.SALAS.put(key, JSON.stringify(msgs), { expirationTtl: 14400 });

    return new Response(JSON.stringify({ ok: true, idx: msg.idx }), {
      headers: { ...cors, "Content-Type": "application/json" }
    });
  } catch (e) {
    return jsonError("Error: " + e.message, 500, cors);
  }
}

const LANG_FLAGS = {
  es:"🇲🇽", en:"🇺🇸", pt:"🇧🇷", fr:"🇫🇷", de:"🇩🇪",
  it:"🇮🇹", zh:"🇨🇳", ja:"🇯🇵", ko:"🇰🇷", ru:"🇷🇺", ar:"🇸🇦"
};

async function handleLeer(request, env, url, cors) {
  try {
    const codigo = url.pathname.split("/sala/")[1]?.toUpperCase();
    const desde = parseInt(new URL(request.url).searchParams.get("desde") || "0");

    const key = `sala_${codigo}`;
    let msgs = [];
    try {
      const raw = await env.SALAS.get(key);
      if (raw) msgs = JSON.parse(raw);
    } catch {}

    const desdeTs = parseInt(desde);
    const nuevos = desdeTs < 0
      ? []
      : msgs.filter(m => m.ts > desdeTs);
    const ahora = Date.now();

    // ── Solo contar heartbeats y unirse recientes (45s) ──
    const recientes = msgs.filter(m =>
      m.ts > ahora - 45000 &&
      m.nombre &&
      (m.tipo === "heartbeat" || m.tipo === "unirse")
    );

    // Excluir personas que enviaron "salir"
    const salidos = new Set(
      msgs.filter(m => m.ts > ahora - 45000 && m.tipo === "salir").map(m => m.nombre)
    );

    // Personas únicas por nombre, sin los que salieron
    const personas = new Map();
    for (const m of recientes) {
      if (m.nombre && !salidos.has(m.nombre)) {
        personas.set(m.nombre, { lang: m.lang || m.langOrigen, rol: m.rol });
      }
    }

    const todosLosLangs = [...new Set(
      [...personas.values()].map(p => p.lang).filter(Boolean)
    )];

    const porLang = {};
    for (const [, p] of personas) {
      if (p.lang) porLang[p.lang] = (porLang[p.lang] || 0) + 1;
    }
    const resumen = Object.entries(porLang).map(([lang, n]) => ({
      lang, n, flag: LANG_FLAGS[lang] || "🌐"
    }));

    const ultimoMsgTs = msgs.length > 0 ? msgs[msgs.length - 1].ts : 0;

    const listaPersonas = [...personas].map(([nombre, p]) => ({
      nombre, rol: p.rol, lang: p.lang, flag: LANG_FLAGS[p.lang] || "🌐"
    }));

    return new Response(JSON.stringify({
      mensajes: nuevos,
      participantes: personas.size || 1,
      todosLosLangs,
      resumen,
      personas: listaPersonas,
      ultimoTs: ultimoMsgTs,
      ts: ahora
    }), {
      headers: { ...cors, "Content-Type": "application/json" }
    });
  } catch (e) {
    return jsonError("Error: " + e.message, 500, cors);
  }
}

// ═══════════════════════════════════════════════════════════════
// TTS — Deepgram Aura-2
// ═══════════════════════════════════════════════════════════════
async function handleTTS(request, env, cors) {
  try {
    const { texto, modelo } = await request.json();
    if (!texto) return jsonError("Falta texto", 400, cors);

    const voice = modelo || "aura-2-estrella-es";

    const res = await fetch(`https://api.deepgram.com/v1/speak?model=${voice}`, {
      method: "POST",
      headers: {
        "Authorization": `Token ${env.DEEPGRAM_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ text: texto })
    });

    if (!res.ok) {
      const err = await res.text();
      return jsonError("Deepgram TTS: " + err.substring(0, 100), 502, cors);
    }

    const audioBuffer = await res.arrayBuffer();
    return new Response(audioBuffer, {
      headers: {
        ...cors,
        "Content-Type": "audio/mpeg",
        "Cache-Control": "no-cache",
      }
    });
  } catch (e) {
    return jsonError("Error TTS: " + e.message, 500, cors);
  }
}

// ═══════════════════════════════════════════════════════════════
// TRANSCRIPCIÓN — Deepgram nova-2
// ═══════════════════════════════════════════════════════════════
const DEEPGRAM_LANGS = {
  es: "es", en: "en", pt: "pt", fr: "fr",
  de: "de", it: "it", zh: "zh", ja: "ja",
  ko: "ko", ru: "ru", ar: "ar"
};

async function handleTranscribir(request, env, cors) {
  try {
    const formData = await request.formData();
    const audio = formData.get("audio");
    const idioma = formData.get("idioma") || "es";
    const contexto = formData.get("contexto") || "";

    if (!audio) return jsonError("Falta audio", 400, cors);

    const audioBuffer = await audio.arrayBuffer();
    const langCode = DEEPGRAM_LANGS[idioma] || "es";

    const VOCAB_BIBLICO = [
      "Jehová","Yahvé","Elohim","Mesías","Jesucristo","Zofar","Eliú",
      "Bildad","Elifaz","Job","Satanás","Salomón","Eclesiastés","Proverbios",
      "misericordia","santidad","pacto","tribulación","redención","salvación",
      "gracia","arrepentimiento","resurrección","evangelio","legalismo"
    ];
    // Palabras que Deepgram suele confundir entre sí por sonar parecido
    // ("graduación" se quitó: el modelo la confundía con "grabación" y casi no se usa en predicaciones)
    const VOCAB_EXTRA = [
      "grabación","licenciado","congregación","predicación"
    ];
    const vocabTerminos = [...VOCAB_BIBLICO, ...VOCAB_EXTRA];
    if (contexto) vocabTerminos.push(...extraerKeywords(contexto).split(",").filter(Boolean));

    // nova-3 + keyterm: reemplaza al viejo nova-2 + keywords, mejor precisión
    // y vocabulario personalizado (hasta 90% más de reconocimiento de términos clave)
    const params = new URLSearchParams({
      model: "nova-3",
      language: langCode,
      punctuate: "true",
      smart_format: "true",
    });
    for (const termino of vocabTerminos) params.append("keyterm", termino);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    const res = await fetch(
      `https://api.deepgram.com/v1/listen?${params}`,
      {
        method: "POST",
        headers: {
          "Authorization": `Token ${env.DEEPGRAM_API_KEY}`,
          "Content-Type": audio.type || "audio/webm",
        },
        body: audioBuffer,
        signal: controller.signal,
      }
    );
    clearTimeout(timeout);

    if (!res.ok) {
      const err = await res.text();
      return jsonError("Deepgram: " + err.substring(0, 200), 502, cors);
    }

    const data = await res.json();
    let texto = data?.results?.channels?.[0]?.alternatives?.[0]?.transcript || "";
    texto = limpiarPorcentajes(texto);

    return new Response(JSON.stringify({ texto }), {
      headers: { ...cors, "Content-Type": "application/json" }
    });
  } catch (e) {
    return jsonError("Error: " + e.message, 500, cors);
  }
}

function limpiarPorcentajes(texto) {
  return texto
    .replace(/(\d+)\s+por\s+(?:cien(?:to)?|100)/gi, "$1%")
    .replace(/(\d+)\s+porciento/gi, "$1%")
    .replace(/(\d+)\s+por\s+ciento/gi, "$1%");
}

function extraerKeywords(texto) {
  const palabras = texto.split(/\s+/).filter(p => p.length > 5);
  return palabras.slice(-5).join(",");
}

// ═══════════════════════════════════════════════════════════════
// TRADUCCIÓN — Claude
// ═══════════════════════════════════════════════════════════════
async function handleTraducir(request, env, cors) {
  try {
    const { texto, idiomaOrigen, idiomasDestino, contextoPrevio } = await request.json();
    if (!texto || !idiomaOrigen || !idiomasDestino?.length)
      return jsonError("Faltan parámetros", 400, cors);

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

const cacheTraduccion = new Map();

const NOMBRES_IDIOMA = {
  es:"Español", en:"English", pt:"Português", fr:"Français",
  de:"Deutsch", it:"Italiano", zh:"Chino", ja:"Japonés",
  ko:"Coreano", ru:"Ruso", ar:"Árabe"
};

const REGLAS_SISTEMA = `Eres un intérprete simultáneo profesional para predicaciones evangélicas.

REGLAS:
1. Traduce de forma FIEL y NATURAL — como hablaría un predicador nativo en el idioma destino.
2. Conserva el SENTIDO exacto pero usa gramática natural del idioma destino.
3. Términos bíblicos exactos: Señor→Lord, Jehová→Jehovah, pueblo escogido→chosen people, misericordia→mercy, santidad→holiness, gracia→grace, apartado→set apart.
4. Porcentajes: siempre usa "%" no "per 100" ni "percent 100".
5. Si la frase está incompleta, tradúcela tal como está sin completar ni agregar.
6. DEVUELVE ÚNICAMENTE la traducción. Sin notas, sin asteriscos, sin explicaciones.`;

async function traducirConClaude(texto, origen, destino, env, contextoPrevio) {
  const cacheKey = `${origen}→${destino}:${texto.trim().toLowerCase().slice(0, 80)}`;
  if (cacheTraduccion.has(cacheKey)) return cacheTraduccion.get(cacheKey);

  const N = NOMBRES_IDIOMA;

  const claudeCtrl = new AbortController();
  const claudeTimeout = setTimeout(() => claudeCtrl.abort(), 6000);

  let mensaje = `Traduce del ${N[origen]||origen} al ${N[destino]||destino}.`;
  if (contextoPrevio) mensaje += `\nContexto de la frase anterior (NO la traduzcas, solo úsala para mantener coherencia): ${contextoPrevio}`;
  mensaje += `\n\nTexto: ${texto}`;

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
    },
    signal: claudeCtrl.signal,
    body: JSON.stringify({
      model: "claude-sonnet-4-6",
      max_tokens: 400,
      system: [{ type: "text", text: REGLAS_SISTEMA, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: mensaje }]
    })
  });

  clearTimeout(claudeTimeout);
  if (!res.ok) {
    const errBody = await res.text();
    console.log("Claude error " + res.status + ": " + errBody.slice(0, 300));
    throw new Error("Claude " + res.status);
  }
  const data = await res.json();
  const resultado = data.content?.[0]?.text?.trim() || "";

  if (cacheTraduccion.size > 200) {
    cacheTraduccion.delete(cacheTraduccion.keys().next().value);
  }
  cacheTraduccion.set(cacheKey, resultado);
  return resultado;
}

function jsonError(msg, status, cors) {
  return new Response(JSON.stringify({ error: msg }), {
    status, headers: { ...cors, "Content-Type": "application/json" }
  });
}
