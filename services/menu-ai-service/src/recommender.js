const normalize = value => String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
const categories = ['Cervezas', 'Piqueos', 'Entradas', 'Fondos', 'Bebidas', 'Postres', 'Combos'];
const lexicon = {
  fresh: ['fresco', 'fria', 'frio', 'refrescante', 'citrico', 'limon', 'liviano', 'ligero'],
  hearty: ['contundente', 'saciante', 'abundante', 'llenador', 'generoso', 'hambre'],
  crunchy: ['crocante', 'crujiente', 'frito', 'dorado'], spicy: ['picante', 'aji', 'chili', 'spicy'],
  sweet: ['dulce', 'chocolate', 'miel'], savory: ['salado', 'salada', 'salado', 'comida'],
  share: ['compartir', 'grupo', 'amigos', 'comensales'], quick: ['rapido', 'pronto', 'urgente', 'sin esperar'],
  cheap: ['barato', 'barata', 'economico', 'economica', 'menos caro', 'mas barato']
};
const termsIn = (text, words) => words.some(w => text.includes(w));
const dishText = p => normalize(`${p.nombre} ${p.categoria} ${p.descripcion} ${(p.ingredientes || []).join(' ')} ${(p.etiquetas || []).join(' ')}`);

function parseIntent(text) {
  const q = normalize(text);
  const budget = q.match(/(?:s\s*\/?\s*|soles?\s*|presupuesto(?:\s+(?:de|maximo))?\s*|maximo\s*|max\s*|hasta\s*|menos de\s*|no mas de\s*)(\d{1,4}(?:[.,]\d{1,2})?)/);
  const time = q.match(/(?:en|menos de|maximo|hasta|demora(?:r)?|rapido en)\s*(\d{1,3})\s*(?:minutos?|mins?)/);
  const persons = q.match(/(\d+)\s*(?:personas?|amigos?|comensales?)/) || q.match(/(?:somos|para)\s+(\d+)\b/);
  const preferences = Object.entries(lexicon).filter(([, words]) => termsIn(q, words)).map(([key]) => key);
  const category = categories.filter(c => q.includes(normalize(c)) || (c === 'Piqueos' && /piqueo|snack|alita|tequeno|tabla/.test(q)) || (c === 'Fondos' && /plato fuerte|hamburguesa|milanesa|lomo/.test(q)) || (c === 'Cervezas' && /cerveza|birra|ipa|lager/.test(q)));
  const exclude = [];
  for (const c of categories) if (new RegExp(`(?:no|sin|evita|nada de)\\s+(?:quiero\\s+|deseo\\s+)?${normalize(c)}`).test(q)) exclude.push(c);
  if (/no (?:quiero|deseo) cerveza|sin cerveza|nada de cerveza/.test(q) && !exclude.includes('Cervezas')) exclude.push('Cervezas');
  return {
    q, budget: budget ? Number(budget[1].replace(',', '.')) : null,
    maxMinutes: time ? Number(time[1]) : null,
    people: persons ? Math.max(1, Math.min(20, Number(persons[1]))) : termsIn(q, lexicon.share) ? 2 : 1,
    preferences, category, exclude,
    pairing: /marid|acompan|combinar|va bien con|para tomar con/.test(q),
    cheaper: termsIn(q, lexicon.cheap),
    quick: termsIn(q, lexicon.quick),
    negatesSpicy: /no (?:quiero|muy)? ?picante|sin picante|nada picante/.test(q),
    negatesSweet: /no (?:quiero|tan)? ?dulce|sin dulce|nada dulce/.test(q),
    negatesAlcohol: /sin alcohol|no alcohol|no quiero alcohol/.test(q)
  };
}

function needForSegment(segment) {
  const q = normalize(segment);
  if (/postre|dulce|chocolate|brownie|helado/.test(q)) return { label: 'postre', categories: ['Postres'] };
  if (/comida\s+(?:bien\s+)?fria|plato\s+frio|algo\s+salado/.test(q)) return { label: 'comida', categories: ['Piqueos', 'Fondos', 'Entradas', 'Combos'] };
  if (/cerveza|birra|ipa|lager|rubia|negra|barril/.test(q)) return { label: 'cerveza', categories: ['Cervezas'] };
  if (/bebida|tomar|limonada|refresco|chicha|sin alcohol|fria|frio/.test(q)) return { label: 'bebida', categories: ['Bebidas'] };
  if (/piqueo|entrada|snack|alita|tequeno|tabla/.test(q)) return { label: 'piqueo', categories: ['Piqueos', 'Entradas'] };
  if (/fondo|plato fuerte|comida|salad[oa]|hamburguesa|milanesa|lomo/.test(q)) return { label: 'comida', categories: ['Fondos', 'Piqueos', 'Entradas', 'Combos'] };
  return null;
}

function parseNeeds(message, history) {
  const normalized = normalize(message);
  const continuation = isContinuationMessage(message);
  const historyText = continuation ? history.filter(h => h.role === 'user').slice(-4).map(h => h.text).join(' ') : '';
  const context = `${historyText} ${message}`.trim();
  const segmentationText = String(message || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const segments = segmentationText.split(/[,;]|\s+(?:y(?:\s+(?:tambien|ademas))?|ademas|tambien|luego)\s+/).map(normalize).filter(Boolean);
  const needs = [];
  for (const segment of segments) {
    const need = needForSegment(segment);
    if (need && !needs.some(n => n.label === need.label)) needs.push({ ...need, query: `${continuation ? historyText + ' ' : ''}${segment} ${message}`.trim() });
  }
  if (needs.length > 1) return { context, needs };
  const singleNeed = needForSegment(message);
  return { context, needs: [{ ...(singleNeed || { label: 'recomendación', categories: [] }), query: context }] };
}

function isContinuationMessage(message) {
  return /^(y|tambien|ademas|otra|otro|algo mas|de eso|con eso|para acompanarlo)\b/.test(normalize(message));
}

function rankedForNeed(menu, query, need, avoidIds = new Set()) {
  const intent = parseIntent(query);
  const allowed = (need.categories.length ? menu.filter(p => need.categories.includes(p.categoria)) : menu).filter(p => Number(p.stock ?? 0) > 0);
  const pool = allowed;
  if (!pool.length) return [];
  const ranked = pool.map(p => {
    const text = dishText(p); let score = 0;
    for (const token of intent.q.split(' ').filter(t => t.length > 2)) if (text.includes(token) || text.split(' ').some(w => w.startsWith(token) || token.startsWith(w))) score += Math.min(4, 1 + token.length / 4);
    if (intent.category.includes(p.categoria)) score += 8;
    if (intent.budget !== null) score += p.precio <= intent.budget ? 8 : -Math.min(24, 8 + (p.precio - intent.budget));
    if (intent.cheaper) score += Math.max(-5, 10 - Number(p.precio || 0) / 5);
    if (intent.maxMinutes !== null) score += p.tiempoPreparacion <= intent.maxMinutes ? 7 : -Math.min(18, 6 + p.tiempoPreparacion - intent.maxMinutes);
    if (intent.quick) score += Math.max(-8, 8 - Number(p.tiempoPreparacion || 15) / 2);
    if (intent.people > 1 && ['Piqueos', 'Entradas', 'Combos'].includes(p.categoria)) score += 5;
    if (intent.pairing && ['Piqueos', 'Fondos', 'Entradas'].includes(p.categoria)) score += 5;
    if (intent.preferences.includes('fresh') && /fresco|refresc|limon|citrico|ligero/.test(text)) score += 5;
    if (/comida\s+fria|plato\s+frio/.test(intent.q)) {
      if (/ceviche|causa|ensalada|frio|fresco/.test(text)) score += 12;
      if (/caliente|frito|horno|asado/.test(text)) score -= 7;
    }
    if (intent.preferences.includes('crunchy') && /crocante|crujiente|frito|dorado/.test(text)) score += 6;
    if (intent.preferences.includes('spicy') && /picante|aji|spicy/.test(text)) score += 6;
    if (intent.preferences.includes('sweet') && (p.categoria === 'Postres' || /dulce|chocolate/.test(text))) score += 7;
    if (intent.negatesSpicy && /picante|aji|spicy/.test(text)) score -= 30;
    if (intent.negatesSweet && (p.categoria === 'Postres' || /dulce|chocolate/.test(text))) score -= 24;
    if (intent.negatesAlcohol && p.categoria === 'Cervezas') score -= 40;
    if (intent.exclude.includes(p.categoria)) score -= 50;
    if ((p.etiquetas || []).includes('Recomendado')) score += 1;
    if (avoidIds.has(String(p._id))) score -= 32;
    return { p, score };
  }).sort((a, b) => b.score - a.score || a.p.precio - b.p.precio);
  const intentBudget = parseIntent(query).budget;
  const withinBudget = intentBudget === null ? ranked : ranked.filter(x => x.p.precio <= intentBudget);
  const viable = (withinBudget.length ? withinBudget : ranked).filter(({ p }) => fitsNeed(p, need, query));
  const freshOptions = viable.filter(({ p }) => !avoidIds.has(String(p._id)));
  return freshOptions.length ? freshOptions : viable;
}
const rankForNeed = (menu, query, need) => rankedForNeed(menu, query, need)[0]?.p;

const catalogProjection = menu => menu.map(p => ({
  id: String(p._id),
  nombre: p.nombre,
  categoria: p.categoria,
  precio: p.precio,
  descripcion: String(p.descripcion || '').slice(0, 180)
}));
const geminiCatalogProjection = menu => menu.map(p => ({
  id: String(p._id),
  nombre: p.nombre,
  categoria: p.categoria,
  precio: p.precio,
  tiempoPreparacion: p.tiempoPreparacion,
  descripcion: p.descripcion,
  imagen: p.imagen
}));
function fitsNeed(dish, need, query) {
  if (!dish || (need.categories.length && !need.categories.includes(dish.categoria))) return false;
  const intent = parseIntent(query || need.query);
  const text = dishText(dish);
  if (intent.budget !== null && Number(dish.precio) > intent.budget) return false;
  if (intent.maxMinutes !== null && Number(dish.tiempoPreparacion) > intent.maxMinutes) return false;
  if (intent.negatesAlcohol && dish.categoria === 'Cervezas') return false;
  if (intent.negatesSpicy && /picante|aji|spicy/.test(text)) return false;
  if (intent.negatesSweet && (dish.categoria === 'Postres' || /dulce|chocolate/.test(text))) return false;
  if (need.label === 'comida' && /comida\s+(?:bien\s+)?fria|plato\s+frio/.test(intent.q) && dish.categoria === 'Bebidas') return false;
  return true;
}

function explainFallback(dish, need, query) {
  const intent = parseIntent(query);
  const text = dishText(dish);
  if (need.label === 'postre' || dish.categoria === 'Postres') return `${dish.nombre} aporta el toque dulce que buscas y está en nuestra carta.`;
  if (need.label === 'bebida' && intent.preferences.includes('fresh')) return `${dish.nombre} es una opción fresca para acompañar tu visita.`;
  if (need.label === 'comida' && /comida\s+fria|plato\s+frio/.test(intent.q) && /ceviche|causa|fresco/.test(text)) return `${dish.nombre} encaja con una comida fresca y de servicio frío.`;
  if (intent.preferences.includes('crunchy') && /crocante|crujiente|frito|dorado/.test(text)) return `${dish.nombre} destaca por su textura crocante, tal como pediste.`;
  if (intent.preferences.includes('hearty')) return `${dish.nombre} es una alternativa sustanciosa para cuando quieres quedar satisfecho.`;
  if (intent.pairing) return `${dish.nombre} acompaña bien el estilo de piqueo o comida que buscas.`;
  if (intent.budget !== null) return `${dish.nombre} está dentro de tu presupuesto y coincide con tu antojo.`;
  return `${dish.nombre} coincide con lo que buscas y forma parte de nuestra carta.`;
}

function localFallbackMessage(recommendations, query) {
  if (!recommendations.length) return 'No encontré una opción disponible que coincida con ese pedido. Cuéntame otro antojo y reviso la carta.';
  const names = recommendations.map(item => item.nombre).join(', ');
  const styles = [
    `Por lo que me cuentas, te propongo ${names}. ${recommendations[0].motivo}`,
    `Para ese antojo, estas opciones de la carta pueden funcionar: ${names}. ${recommendations[0].motivo}`,
    `Revisé la carta y elegiría ${names}. ${recommendations[0].motivo}`
  ];
  const hash = [...normalize(query)].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return styles[hash % styles.length];
}

const normalizeModelName = name => String(name || '').trim().toLowerCase();

async function resolveOllamaModel(baseUrl, configuredModel, signal) {
  const configured = normalizeModelName(configuredModel || 'qwen2.5:3b');
  const tagsController = new AbortController();
  const tagsTimeout = setTimeout(() => tagsController.abort(), 3500);
  const tagsSignal = AbortSignal.any ? AbortSignal.any([signal, tagsController.signal]) : tagsController.signal;
  try {
    const response = await fetch(`${baseUrl}/api/tags`, { signal: tagsSignal });
    if (!response.ok) throw new Error(`Ollama tags HTTP ${response.status}`);
    const installed = (await response.json()).models || [];
    if (!installed.length) return configured;
    const exact = installed.find(model => normalizeModelName(model.name || model.model) === configured);
    if (exact) return exact.name || exact.model;
    if (!configuredModel) return installed[0].name || installed[0].model || configured;
    return installed[0].name || installed[0].model || configured;
  } catch (error) {
    if (signal.aborted) throw error;
    console.warn('No se pudo leer /api/tags; se probará el modelo configurado:', error.message);
    return configured;
  } finally { clearTimeout(tagsTimeout); }
}

async function askOllama(message, history, catalog, needs, previousIds) {
  const baseUrl = String(process.env.OLLAMA_URL || 'http://localhost:11434').replace(/\/+$/, '');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Number(process.env.OLLAMA_TIMEOUT_MS) || 120000);
  try {
    const model = await resolveOllamaModel(baseUrl, process.env.OLLAMA_MODEL, controller.signal);
    const instruction = `Eres el anfitrión y mesero experto de Beer & Creer. Analiza con sentido común los antojos, salado/dulce/fresco/contundente, presupuesto, maridaje, rapidez, porciones y pedidos con varias necesidades (por ejemplo comida + bebida + postre). Atiende cada necesidad detectada y recomienda un producto por necesidad cuando el catálogo lo permita. Respeta restricciones y presupuesto total indicado. Si el usuario cambió de petición, evita repetir productos de los IDs recién recomendados salvo que pida explícitamente ese producto o no exista otra coincidencia. Escoge EXCLUSIVAMENTE productos del catálogo; jamás inventes productos, IDs, categorías, precios, descripciones, tiempos o URLs. Devuelve solo JSON válido con esta forma: {"mensaje":"respuesta amable, natural y variada que explique la selección","recomendaciones":[{"id":"ID exacto del catálogo","motivo":"explicación breve y concreta"}]}. No repitas el mensaje anterior ni uses una plantilla fija. Si no existe una coincidencia real, devuelve recomendaciones vacías.`;
    const priorHistory = history.slice(-4);
    if (priorHistory.at(-1)?.role === 'user' && priorHistory.at(-1)?.text === message) priorHistory.pop();
    const historyMessages = priorHistory.filter(item => item.text).map(item => ({
      role: item.role === 'assistant' ? 'assistant' : 'user',
      content: `${item.text}${item.role === 'assistant' && item.recommendedIds?.length ? `\nIDs recomendados anteriormente: ${item.recommendedIds.join(', ')}` : ''}`
    }));
    const currentContext = JSON.stringify({
      mensajeActual: message,
      necesidadesDetectadas: needs.map(need => ({ etiqueta: need.label, peticion: need.query, categoriasPermitidas: need.categories })),
      idsRecomendadosPreviamente: previousIds
    });
    const response = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST', signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: `${instruction}\n\nCatálogo disponible completo y fuente de verdad (JSON):\n${JSON.stringify(catalog)}` },
          ...historyMessages,
          { role: 'user', content: currentContext }
        ],
        format: 'json', stream: false, keep_alive: '30m', options: { temperature: 0.3, num_predict: 260 }
      })
    });
    if (!response.ok) throw new Error(`Ollama /api/chat respondió HTTP ${response.status}`);
    const body = await response.json();
    const raw = body.message?.content;
    if (!raw) throw new Error('Ollama devolvió una respuesta vacía.');
    return { ...JSON.parse(raw), modeloUsado: body.model || model };
  } finally { clearTimeout(timeout); }
}

async function askGemini(message, history, catalog, needs, previousIds) {
  const model = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Number(process.env.GEMINI_TIMEOUT_MS) || 45000);
  const instruction = `Eres el anfitrión y mesero experto de Beer & Creer. Recomienda con sentido común para antojos, preferencias, presupuesto, maridaje, rapidez y varias necesidades. Atiende cada necesidad detectada cuando el catálogo lo permita. Evita repetir los IDs recomendados previamente si cambió la petición. El catálogo incluido en el último mensaje es la única fuente permitida: selecciona exclusivamente sus IDs y no inventes productos. Devuelve JSON con mensaje y recomendaciones, cada recomendación con id exacto y motivo breve. Si no hay coincidencia, devuelve recomendaciones vacías.`;
  const modelHistory = history.slice(-8).filter(item => item.text).map(item => ({
    role: item.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: `${item.text}${item.role === 'assistant' && item.recommendedIds?.length ? `\nIDs recomendados: ${item.recommendedIds.join(', ')}` : ''}` }]
  }));
  if (modelHistory[0]?.role === 'model') modelHistory.shift();
  const prompt = JSON.stringify({
    catalogoDisponible: catalog,
    mensajeActual: message,
    necesidadesDetectadas: needs.map(need => ({ etiqueta: need.label, peticion: need.query, categoriasPermitidas: need.categories })),
    idsRecomendadosPreviamente: previousIds
  });
  if (modelHistory.at(-1)?.role === 'user' && modelHistory.at(-1)?.parts?.[0]?.text === message) modelHistory.pop();
  modelHistory.push({ role: 'user', parts: [{ text: prompt }] });
  try {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST', signal: controller.signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: instruction }] },
        contents: modelHistory,
        generationConfig: { responseMimeType: 'application/json', temperature: 0.3, maxOutputTokens: 700 }
      })
    });
    if (!response.ok) throw new Error(`Gemini respondió HTTP ${response.status}`);
    const body = await response.json();
    const raw = body.candidates?.[0]?.content?.parts?.map(part => part.text || '').join('').trim();
    if (!raw) throw new Error('Gemini devolvió una respuesta vacía.');
    return { ...JSON.parse(raw), modeloUsado: model };
  } finally { clearTimeout(timeout); }
}

export async function recommend(menu, message, history = []) {
  const uniqueMenu = [...new Map((Array.isArray(menu) ? menu : []).filter(p => p?.nombre).map(p => [normalize(p.nombre), p])).values()];
  const safeHistory = (Array.isArray(history) ? history : []).filter(item => item && typeof item.text === 'string').slice(-8).map(item => ({
    role: item.role === 'assistant' ? 'assistant' : 'user',
    text: item.text.slice(0, 500),
    recommendedIds: Array.isArray(item.recommendedIds) ? item.recommendedIds.map(String).slice(0, 8) : []
  }));
  const { context, needs } = parseNeeds(message, safeHistory);
  const previousTurn = [...safeHistory].reverse().find(item => item.role === 'assistant' && item.recommendedIds.length);
  const previouslyRecommended = new Set(previousTurn?.recommendedIds || []);
  const explicitDishRequest = uniqueMenu.some(dish => normalize(message).includes(normalize(dish.nombre)));
  const avoidIds = explicitDishRequest ? new Set() : previouslyRecommended;
  const localPicks = needs.map(need => ({ need, p: rankedForNeed(uniqueMenu, need.query || context, need, avoidIds)[0]?.p })).filter(item => item.p);
  const catalog = catalogProjection(uniqueMenu);
  const geminiCatalog = geminiCatalogProjection(uniqueMenu);
  let llmResponse = null;
  try {
    llmResponse = process.env.GEMINI_API_KEY?.trim()
      ? await askGemini(message, safeHistory, geminiCatalog, needs, [...previouslyRecommended])
      : await askOllama(message, safeHistory, catalog, needs, [...previouslyRecommended]);
  } catch (error) {
    console.warn(process.env.GEMINI_API_KEY?.trim() ? 'Gemini no disponible; se usarán recomendaciones locales:' : 'Ollama no disponible; se usarán recomendaciones locales:', error.message);
  }
  const byId = new Map(uniqueMenu.map(p => [String(p._id), p]));
  const byExactName = new Map(uniqueMenu.map(p => [String(p.nombre).trim(), p]));
  const llmRows = Array.isArray(llmResponse?.recomendaciones) ? llmResponse.recomendaciones : [];
  const resolveDish = row => byId.get(String(row?.id || row?.platoId || '')) || byExactName.get(String(row?.nombre || '').trim());
  const selected = [];
  for (let i = 0; i < localPicks.length; i++) {
    const local = localPicks[i];
    const llmRow = llmRows.find(row => {
      const dish = resolveDish(row);
      if (!dish || selected.some(x => String(x._id) === String(dish._id))) return false;
      if (avoidIds.has(String(dish._id)) && String(local.p._id) !== String(dish._id)) return false;
      return fitsNeed(dish, local.need, local.need.query || context);
    });
    const dish = llmRow ? resolveDish(llmRow) : local.p;
    const reason = llmRow?.motivo || llmRow?.razon || explainFallback(dish, local.need, local.need.query || context);
    selected.push({ dish, reason, fromOllama: Boolean(llmRow) });
  }
  if (needs.length > 1) for (const row of llmRows) {
    const dish = resolveDish(row);
    const matchingNeed = needs.find(need => fitsNeed(dish, need, need.query || context));
    const matchingPick = localPicks.find(pick => pick.need === matchingNeed);
    const repeatAllowed = !avoidIds.has(String(dish?._id)) || String(matchingPick?.p?._id) === String(dish?._id);
    if (dish && !selected.some(x => String(x.dish._id) === String(dish._id)) && matchingNeed && repeatAllowed) {
      selected.push({ dish, reason: row.motivo || row.razon || explainFallback(dish, matchingNeed, matchingNeed.query || context), fromOllama: true });
    }
  }
  let budgetConflict = false;
  const totalBudget = parseIntent(context).budget;
  if (needs.length > 1 && totalBudget !== null && selected.reduce((sum, row) => sum + Number(row.dish.precio || 0), 0) > totalBudget) {
    const candidateLists = needs.map(need => rankedForNeed(uniqueMenu, need.query || context, need, avoidIds));
    let best = null;
    const search = (index, rows, total, score) => {
      if (total > totalBudget) return;
      if (index === candidateLists.length) {
        if (!best || score > best.score) best = { rows, score };
        return;
      }
      for (const candidate of candidateLists[index]) {
        if (rows.some(row => String(row.dish._id) === String(candidate.p._id))) continue;
        search(index + 1, [...rows, { dish: candidate.p, reason: `${candidate.p.nombre} encaja con ${needs[index].label} y el presupuesto indicado.`, fromOllama: false }], total + Number(candidate.p.precio || 0), score + candidate.score);
      }
    };
    search(0, [], 0, 0);
    if (best) selected.splice(0, selected.length, ...best.rows);
    else {
      budgetConflict = true;
      const affordable = candidateLists.flat().filter(candidate => Number(candidate.p.precio || 0) <= totalBudget).sort((a, b) => a.p.precio - b.p.precio || b.score - a.score)[0];
      selected.splice(0, selected.length, ...(affordable ? [{ dish: affordable.p, reason: `${affordable.p.nombre} cabe en el presupuesto; la combinación completa de categorías lo supera.`, fromOllama: false }] : []));
    }
  }
  const recommendations = selected.map(({ dish, reason }) => ({ ...(typeof dish.toObject === 'function' ? dish.toObject() : dish), id: String(dish._id), motivo: String(reason).slice(0, 280), razon: String(reason).slice(0, 280) }));
  const primary = recommendations[0] || null;
  const messageText = String(budgetConflict
    ? `Con S/ ${totalBudget.toFixed(2)} no alcanza para cubrir todas las categorías que pediste. ${primary ? `Dentro de ese monto, ${primary.nombre} es una buena opción para empezar.` : 'Prueba aumentando el presupuesto.'}`
    : (selected.length && selected.every(row => row.fromOllama) ? llmResponse?.mensaje : null) || localFallbackMessage(recommendations, message)).slice(0, 800);
  return { mensaje: messageText, platoRecomendado: primary, recomendaciones: recommendations, alternativas: recommendations.slice(1) };
}
