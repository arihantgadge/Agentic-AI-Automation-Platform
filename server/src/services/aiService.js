/**
 * AI provider access (spec.md §4.7).
 * Order: OpenRouter (if OPENROUTER_API_KEY) -> Gemini (if GEMINI_API_KEY) -> deterministic rule-based builder.
 * Never logs prompts' secrets or API keys.
 */
const { env } = require('../config/env');
const logger = require('../utils/logger');
const { getCatalog, getNodeDefinition, validateGraph } = require('./nodeCatalog');
const { buildFromPrompt } = require('./ruleBasedGenerator');
const { autoLayout } = require('./graphLayout');
const { sanitizeGraph } = require('./workflowService');

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const DEFAULT_OPENROUTER_MODEL = 'openrouter/auto';
const DEFAULT_GEMINI_MODEL = 'gemini-flash-latest';
const TIMEOUT_MS = 45000;

class ProviderError extends Error {
  constructor(provider, message) {
    super(message);
    this.provider = provider;
  }
}

// ---------------------------------------------------------------------------
// Providers
// ---------------------------------------------------------------------------

async function callOpenRouter({ system, prompt, json, temperature = 0.2 }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(OPENROUTER_URL, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${env.openrouter.apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': env.clientUrl,
        'X-Title': 'Agentflow AI',
      },
      body: JSON.stringify({
        model: env.openrouter.model || DEFAULT_OPENROUTER_MODEL,
        temperature,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: prompt },
        ],
        ...(json ? { response_format: { type: 'json_object' } } : {}),
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new ProviderError('openrouter', `HTTP ${res.status}: ${body?.error?.message || res.statusText}`);
    }
    const text = body?.choices?.[0]?.message?.content;
    if (!text) throw new ProviderError('openrouter', 'Empty response');
    return text;
  } catch (err) {
    if (err.name === 'AbortError') throw new ProviderError('openrouter', `Timed out after ${TIMEOUT_MS / 1000}s`);
    if (err instanceof ProviderError) throw err;
    throw new ProviderError('openrouter', err.message);
  } finally {
    clearTimeout(timer);
  }
}

let geminiClient = null;
function getGemini() {
  if (!geminiClient) {
    const { GoogleGenAI } = require('@google/genai');
    geminiClient = new GoogleGenAI({ apiKey: env.gemini.apiKey });
  }
  return geminiClient;
}

/** Model that last worked; reused so a working model is tried first. */
let resolvedGeminiModel = null;
/** Ranked models from ListModels, cached for the life of the process. */
let discoveredGeminiModels = null;
const MAX_GEMINI_MODELS_PER_CALL = 3;

function isModelNotFound(err) {
  const text = `${err?.status || ''} ${err?.message || ''}`;
  return /\b404\b|NOT_FOUND|is not found|not supported for generateContent/i.test(text);
}

/** Temporary overload: worth trying another model now and retrying later. */
function isOverloaded(err) {
  const text = `${err?.status || ''} ${err?.message || ''}`;
  return /\b(500|502|503|504)\b|UNAVAILABLE|overloaded|high demand|timed out/i.test(text) || /"INTERNAL"/.test(text);
}

/** Rate limit or quota: another model may still have quota left. */
function isRateLimited(err) {
  const text = `${err?.status || ''} ${err?.message || ''}`;
  return /\b429\b|RESOURCE_EXHAUSTED|rate.?limit|quota/i.test(text);
}

/**
 * Ranks the stable "flash" text models this API key can call, using the ListModels API:
 * newest version first, full models before "lite". Model aliases come and go and single
 * models get overloaded, so this keeps AI steps working without a code change.
 */
async function discoverGeminiModels() {
  if (discoveredGeminiModels) return discoveredGeminiModels;
  const names = [];
  const pager = await getGemini().models.list({ config: { pageSize: 100 } });
  for await (const m of pager) {
    const actions = m.supportedActions || m.supportedGenerationMethods || [];
    if (actions.length && !actions.includes('generateContent')) continue;
    names.push(String(m.name || '').replace(/^models\//, ''));
  }
  const usable = names.filter(
    (n) => /^gemini-[\d.]+-flash/.test(n) && !/preview|exp|image|tts|audio|live|thinking|embedding/i.test(n)
  );
  const version = (n) => (n.match(/^gemini-([\d.]+)/)?.[1] || '0').split('.').map(Number);
  const isLite = (n) => /lite/i.test(n);
  usable.sort((a, b) => {
    if (isLite(a) !== isLite(b)) return isLite(a) ? 1 : -1;
    const [va, vb] = [version(a), version(b)];
    for (let i = 0; i < Math.max(va.length, vb.length); i += 1) {
      if ((vb[i] || 0) !== (va[i] || 0)) return (vb[i] || 0) - (va[i] || 0);
    }
    return a.length - b.length; // prefer the plain name over dated variants
  });
  discoveredGeminiModels = usable;
  return usable;
}

/**
 * Tries the preferred model, then (on "not found", overload or rate limit) up to two other
 * available models. The last error is rethrown so recovery can classify and retry it.
 */
async function callGemini(opts) {
  const preferred = resolvedGeminiModel || env.gemini.model || DEFAULT_GEMINI_MODEL;
  const tried = [];
  let lastErr;
  let candidates = [preferred];
  for (let i = 0; i < candidates.length && tried.length < MAX_GEMINI_MODELS_PER_CALL; i += 1) {
    const model = candidates[i];
    tried.push(model);
    try {
      const text = await callGeminiModel(model, opts);
      if (model !== resolvedGeminiModel && model !== preferred) {
        logger.warn(`Gemini model "${preferred}" failed; used "${model}" (set GEMINI_MODEL to choose one)`);
      }
      resolvedGeminiModel = model;
      return text;
    } catch (err) {
      lastErr = err;
      const switchable = isModelNotFound(err) || isOverloaded(err) || isRateLimited(err);
      if (!switchable) throw err;
      if (isModelNotFound(err) && model === resolvedGeminiModel) resolvedGeminiModel = null;
      if (candidates.length === 1) {
        try {
          candidates = [preferred, ...(await discoverGeminiModels()).filter((m) => m !== preferred)];
        } catch (listErr) {
          logger.warn('Gemini model discovery failed', { error: listErr.message });
        }
      }
    }
  }
  throw lastErr;
}

async function callGeminiModel(model, { system, prompt, json, temperature = 0.2 }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await getGemini().models.generateContent({
      model,
      contents: prompt,
      config: {
        systemInstruction: system,
        temperature,
        abortSignal: controller.signal,
        ...(json ? { responseMimeType: 'application/json' } : {}),
      },
    });
    const text = response.text;
    if (!text) throw new ProviderError('gemini', 'Empty response');
    return text;
  } catch (err) {
    if (err.name === 'AbortError') throw new ProviderError('gemini', `Timed out after ${TIMEOUT_MS / 1000}s`);
    if (err instanceof ProviderError) throw err;
    throw new ProviderError('gemini', err.message?.slice(0, 300) || 'Request failed');
  } finally {
    clearTimeout(timer);
  }
}

/** Configured LLM providers in priority order. */
function availableProviders() {
  const list = [];
  if (env.openrouter.apiKey) list.push({ name: 'openrouter', call: callOpenRouter });
  if (env.gemini.apiKey) list.push({ name: 'gemini', call: callGemini });
  return list;
}

/**
 * Generic completion used by AI nodes (Phase 4). Tries each provider in order.
 * @returns {{ text, provider }}
 */
async function complete({ system, prompt, json = false, temperature }) {
  const providers = availableProviders();
  if (providers.length === 0) {
    const err = new Error('No AI provider configured (set OPENROUTER_API_KEY or GEMINI_API_KEY)');
    err.code = 'MISSING_CREDENTIAL';
    throw err;
  }
  const failures = [];
  const errors = [];
  for (const p of providers) {
    try {
      const text = await p.call({ system, prompt, json, temperature });
      return { text, provider: p.name };
    } catch (err) {
      errors.push(err);
      failures.push(`${p.name}: ${err.message}`);
    }
  }
  const err = new Error(`All AI providers failed: ${failures.join('; ')}`);
  // Overload and rate limits pass with time, so let the recovery agent retry them with backoff.
  if (errors.some(isRateLimited)) err.code = 'RATE_LIMIT';
  else if (errors.every((e) => isOverloaded(e) || isRateLimited(e))) err.code = 'TRANSIENT';
  else err.code = 'API_FAILURE';
  throw err;
}

// ---------------------------------------------------------------------------
// Workflow generation
// ---------------------------------------------------------------------------

function catalogForPrompt() {
  return getCatalog()
    .nodes.map((n) => {
      const fields = n.configSchema
        .map((f) => `${f.name}${f.required ? '*' : ''}:${f.type}${f.options ? `(${f.options.join('|')})` : ''}`)
        .join(', ');
      const handles = n.handles ? ` handles: ${n.handles.join('/')}` : '';
      return `- ${n.type} [${n.category}] "${n.label}" config{${fields}} outputs[${n.outputs.join(', ')}]${handles}`;
    })
    .join('\n');
}

const SYSTEM_PROMPT = `You design automation workflows for the Agentflow platform.
Turn the user's request into a workflow graph using ONLY these node types (* = required config field):
${catalogForPrompt()}

Rules:
- Exactly one trigger node. Use trigger.manual when the request does not say when it should run.
- Node ids are "trigger" for the trigger and "n1", "n2", ... for the rest.
- Every non-trigger node must be reachable from the trigger through edges. No cycles.
- Fill every required config field. Use concrete values from the request (email addresses, #channels, URLs, quoted text).
  If a value cannot be known (e.g. a spreadsheet ID or Discord channel ID), use an empty string.
- Pass data between nodes with templates: {{nodeId.output.field}} using the outputs listed above.
- json fields are JSON strings, e.g. "[\\"{{n1.output.fields.amount}}\\"]".
- For logic.condition, edges leaving it must set sourceHandle to "true" or "false".
- Prefer the fewest nodes that fully satisfy the request.

Respond with ONLY a JSON object of this shape:
{"name": string (max 60 chars), "description": string, "tags": string[],
 "nodes": [{"id": string, "nodeType": string, "label": string, "config": object}],
 "edges": [{"source": string, "target": string, "sourceHandle": "true" | "false" | null}]}`;

function extractJson(text) {
  const trimmed = String(text).trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
    throw new Error('Response was not valid JSON');
  }
}

/** Converts config values to the types each field expects (LLMs often send arrays for json fields). */
function coerceConfig(def, config = {}) {
  const out = {};
  def.configSchema.forEach((f) => {
    let v = config[f.name];
    if (v === undefined || v === null) return;
    if (f.type === 'json' && typeof v !== 'string') v = JSON.stringify(v);
    if (f.type === 'number' && typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))) v = Number(v);
    if (f.type === 'select' && f.options && !f.options.includes(v)) v = f.default ?? f.options[0];
    if (typeof v === 'object') v = JSON.stringify(v);
    out[f.name] = v;
  });
  return out;
}

/** Turns raw LLM JSON into a validated, laid-out workflow, or throws. */
function normalizeLlmWorkflow(raw) {
  if (!raw || !Array.isArray(raw.nodes) || raw.nodes.length === 0) throw new Error('No nodes in response');
  if (raw.nodes.length > 50) throw new Error('Too many nodes in response');

  const nodes = raw.nodes.map((n, i) => {
    const def = getNodeDefinition(n.nodeType || n.type || n.data?.nodeType);
    if (!def) throw new Error(`Unknown node type "${n.nodeType || n.type}"`);
    return {
      id: String(n.id || `n${i + 1}`).replace(/[^\w-]/g, '_').slice(0, 40),
      data: { label: String(n.label || def.label).slice(0, 120), nodeType: def.type, config: coerceConfig(def, n.config || n.data?.config) },
    };
  });

  const ids = new Set(nodes.map((n) => n.id));
  const edges = (Array.isArray(raw.edges) ? raw.edges : [])
    .filter((e) => ids.has(e.source) && ids.has(e.target))
    .map((e) => ({
      id: `e_${e.source}_${e.sourceHandle || 'out'}_${e.target}`,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle === 'true' || e.sourceHandle === 'false' ? e.sourceHandle : null,
      label: e.sourceHandle === 'true' || e.sourceHandle === 'false' ? e.sourceHandle : '',
    }));

  return {
    name: String(raw.name || 'Generated workflow').slice(0, 120),
    description: String(raw.description || '').slice(0, 2000),
    tags: Array.isArray(raw.tags) ? raw.tags.map(String).slice(0, 10) : [],
    nodes,
    edges,
  };
}

/** Validates, lays out and sanitizes a draft. Throws on structural problems. */
function finalize(draft) {
  const laidOut = autoLayout(draft.nodes, draft.edges);
  const { nodes, edges } = sanitizeGraph(laidOut, draft.edges);
  const validation = validateGraph(nodes, edges);
  const triggers = nodes.filter((n) => n.data.category === 'trigger');
  if (validation.errors.length) throw new Error(validation.errors[0].message);
  if (triggers.length !== 1) throw new Error('Workflow must have exactly one trigger');
  if (validation.warnings.some((w) => w.code === 'CYCLE')) throw new Error('Workflow contains a loop');
  if (validation.warnings.some((w) => w.code === 'DISCONNECTED')) throw new Error('Some nodes are not connected');
  return {
    name: draft.name,
    description: draft.description,
    tags: [...new Set(draft.tags.map((t) => t.toLowerCase().trim()).filter(Boolean))].slice(0, 20),
    nodes,
    edges,
    validation,
  };
}

/**
 * Generates a workflow from a natural-language prompt.
 * @returns {{ workflow, generatedBy, attempts: [{ provider, ok, error?, ms }] }}
 */
async function generateWorkflow(prompt) {
  const attempts = [];

  for (const provider of availableProviders()) {
    const started = Date.now();
    try {
      const text = await provider.call({ system: SYSTEM_PROMPT, prompt, json: true });
      const workflow = finalize(normalizeLlmWorkflow(extractJson(text)));
      attempts.push({ provider: provider.name, ok: true, ms: Date.now() - started });
      return { workflow: { ...workflow, sourcePrompt: prompt }, generatedBy: provider.name, attempts };
    } catch (err) {
      logger.warn(`Workflow generation via ${provider.name} failed: ${err.message}`);
      attempts.push({ provider: provider.name, ok: false, error: err.message, ms: Date.now() - started });
    }
  }

  const started = Date.now();
  const workflow = finalize(buildFromPrompt(prompt));
  attempts.push({ provider: 'rule-based', ok: true, ms: Date.now() - started });
  return { workflow: { ...workflow, sourcePrompt: prompt }, generatedBy: 'rule-based', attempts };
}

// ---------------------------------------------------------------------------
// AI node tasks (used by the execution agent)
// ---------------------------------------------------------------------------

const list = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
const asText = (v) => (typeof v === 'string' ? v : JSON.stringify(v ?? ''));

/**
 * Deterministic stand-ins used when no AI provider is configured, so workflows still
 * run end to end in local development. Outputs are marked `_provider: 'offline'`.
 */
const offline = {
  'ai.generateText': ({ prompt }) => ({ text: `[offline] ${asText(prompt).slice(0, 500)}` }),
  'ai.summarize': ({ text, maxWords = 80 }) => {
    const words = asText(text).replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
    const limit = Math.max(5, Number(maxWords) || 80);
    return { summary: words.slice(0, limit).join(' ') + (words.length > limit ? '…' : '') };
  },
  'ai.classify': ({ text, categories }) => {
    const cats = list(categories);
    const lower = asText(text).toLowerCase();
    const hit = cats.find((c) => lower.includes(c.toLowerCase()));
    return { category: hit || cats[0] || 'unknown', confidence: hit ? 0.6 : 0.3 };
  },
  'ai.extractFields': ({ text, fields }) => {
    const src = asText(text);
    const out = {};
    list(fields).forEach((f) => {
      const key = f.toLowerCase();
      const labelled = src.match(new RegExp(`${f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[:=]\\s*([^\\n,;]+)`, 'i'));
      let value = labelled ? labelled[1].trim() : null;
      if (!value && /amount|total|price|cost/.test(key)) value = src.match(/[$€£₹]\s?\d[\d,]*(?:\.\d+)?|\d[\d,]*(?:\.\d+)?\s?(?:USD|EUR|GBP|INR)/i)?.[0] || null;
      if (!value && /email/.test(key)) value = src.match(/[\w.+-]+@[\w-]+\.[\w.]+/)?.[0] || null;
      if (!value && /date/.test(key)) value = src.match(/\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{2,4}/)?.[0] || null;
      if (!value && /vendor|company|from|name/.test(key)) value = src.match(/\bfrom\s+([A-Z][\w&.-]*(?:\s+[A-Z][\w&.-]*)*)/)?.[1] || null;
      out[f] = value;
    });
    return { fields: out };
  },
};

const TASKS = {
  'ai.generateText': (c) => ({
    system: 'You are a helpful assistant inside an automation workflow. Reply with the requested text only.',
    prompt: asText(c.prompt),
    json: false,
    temperature: Number.isFinite(Number(c.temperature)) ? Number(c.temperature) : 0.7,
    parse: (t) => ({ text: t.trim() }),
  }),
  'ai.summarize': (c) => ({
    system: `Summarize the user's text in at most ${Number(c.maxWords) || 80} words. Reply with the summary only.`,
    prompt: asText(c.text),
    json: false,
    temperature: 0.2,
    parse: (t) => ({ summary: t.trim() }),
  }),
  'ai.classify': (c) => ({
    system: `Classify the user's text into exactly one of these categories: ${list(c.categories).join(', ')}. Respond with JSON {"category": string, "confidence": number between 0 and 1}.`,
    prompt: asText(c.text),
    json: true,
    temperature: 0,
    parse: (t) => {
      const r = extractJson(t);
      const cats = list(c.categories);
      const match = cats.find((x) => x.toLowerCase() === String(r.category || '').toLowerCase());
      return { category: match || r.category || cats[0], confidence: Math.min(1, Math.max(0, Number(r.confidence) || 0)) };
    },
  }),
  'ai.extractFields': (c) => ({
    system: `Extract these fields from the user's text: ${list(c.fields).join(', ')}. Respond with a JSON object using exactly those keys; use null when a value is not present.`,
    prompt: asText(c.text),
    json: true,
    temperature: 0,
    parse: (t) => {
      const r = extractJson(t);
      return { fields: Object.fromEntries(list(c.fields).map((f) => [f, r[f] ?? null])) };
    },
  }),
};

/** Runs an AI node. Falls back to the offline stand-in only when no provider is configured. */
async function runTask(nodeType, config) {
  const task = TASKS[nodeType];
  if (!task) {
    const err = new Error(`Unknown AI node "${nodeType}"`);
    err.code = 'API_FAILURE';
    throw err;
  }
  if (availableProviders().length === 0) {
    return { ...offline[nodeType](config), _provider: 'offline' };
  }
  const spec = task(config);
  const { text, provider } = await complete(spec);
  try {
    return { ...spec.parse(text), _provider: provider };
  } catch (e) {
    const err = new Error(`${provider} returned an unreadable response: ${e.message}`);
    err.code = 'API_FAILURE';
    throw err;
  }
}

module.exports = { generateWorkflow, complete, runTask, availableProviders };
