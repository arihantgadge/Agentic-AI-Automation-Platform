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
const { addMissingOutput } = require('../utils/templateResolver');

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const DEFAULT_OPENROUTER_MODEL = 'openrouter/auto';
const TIMEOUT_MS = 45000;

/** Used only when Google's model list cannot be read. */
const FALLBACK_GEMINI_MODELS = ['gemini-flash-latest', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.6-flash'];
const MODEL_LIST_TTL_MS = 6 * 60 * 60 * 1000;
/** Longest one Gemini call may spend across all models. Pause and cancel are only noticed in between. */
const GEMINI_BUDGET_MS = 75000;
const MIN_CALL_MS = 5000;
/** A model that failed is tried last for this long. */
const REST_MS = 5 * 60 * 1000;
/** Shortest useful wait once every model has refused: demand spikes last minutes, not seconds. */
const ALL_BUSY_WAIT_MS = 30000;

/** `status` is the HTTP status, or 0 when no answer came back (network error or timeout). */
class ProviderError extends Error {
  constructor(provider, message, { status = 0, retryAfterMs = 0 } = {}) {
    super(message);
    this.provider = provider;
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

const isRateLimited = (err) => err.status === 429;
/** Overload, rate limits, timeouts and network errors pass with time; other errors do not. */
const isTemporary = (err) => !err.status || err.status === 408 || err.status === 429 || err.status >= 500;

// ---------------------------------------------------------------------------
// Providers: each call resolves to { text, model } or throws a ProviderError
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
      throw new ProviderError('openrouter', `HTTP ${res.status}: ${body?.error?.message || res.statusText}`, { status: res.status });
    }
    const text = body?.choices?.[0]?.message?.content;
    if (!text) throw new ProviderError('openrouter', 'Empty response', { status: res.status });
    return { text, model: body.model };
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
    // SDK 3.x defaults to "v1", which answers 404 for aliases such as gemini-flash-latest.
    geminiClient = new GoogleGenAI({ apiKey: env.gemini.apiKey, apiVersion: 'v1beta' });
  }
  return geminiClient;
}

/**
 * Orders the Flash text models: newest full-size model, then the Flash-Lite models, then older
 * full-size models, then previews. Lite comes second because it has its own capacity, while Google
 * serves several full-size names from one model (3.7 is routed to 3.8), so "the next newest" is
 * often the same overloaded model again.
 */
function rankGeminiModels(names) {
  const version = (n) => n.match(/^gemini-([\d.]+)/)[1].split('.').map(Number);
  const newestFirst = (a, b) => {
    const [[majorA, minorA = 0], [majorB, minorB = 0]] = [version(a), version(b)];
    return majorB - majorA || minorB - minorA || a.length - b.length; // plain names before dated variants
  };
  const isLite = (n) => /lite/i.test(n);
  const isPreview = (n) => /preview/i.test(n);
  const flash = names
    .filter((n) => /^gemini-[\d.]+-flash/.test(n) && !/exp|image|tts|audio|live|thinking|embedding/i.test(n))
    .sort(newestFirst);
  const stable = flash.filter((n) => !isPreview(n));
  const full = stable.filter((n) => !isLite(n));
  return [...full.slice(0, 1), ...stable.filter(isLite), ...full.slice(1), ...flash.filter(isPreview)];
}

let geminiModelList = FALLBACK_GEMINI_MODELS;
let nextListAt = 0;

/** Models to try, best first: GEMINI_MODEL if set, then what this key can use (re-read every few hours). */
async function geminiModels() {
  if (Date.now() >= nextListAt) {
    nextListAt = Date.now() + 60000; // if this read fails, keep the current list and try again in a minute
    try {
      const names = [];
      const pager = await getGemini().models.list({ config: { pageSize: 100, httpOptions: { timeout: 10000 } } });
      for await (const m of pager) {
        const actions = m.supportedActions || [];
        if (!actions.length || actions.includes('generateContent')) names.push(String(m.name || '').replace(/^models\//, ''));
      }
      const ranked = rankGeminiModels(names);
      if (ranked.length) geminiModelList = ranked;
      nextListAt = Date.now() + MODEL_LIST_TTL_MS;
    } catch (err) {
      logger.warn(`Could not list Gemini models: ${toGeminiError(err).message}`);
    }
  }
  const chosen = env.gemini.model;
  return chosen ? [chosen, ...geminiModelList.filter((m) => m !== chosen)] : geminiModelList;
}

/** Models that failed recently: name -> time until which they are tried last. */
const resting = new Map();

/**
 * Asks one model after another until one answers. Models that failed recently go to the back of the
 * queue, so the next step or retry carries on with models that have not just failed.
 */
async function callGemini(opts) {
  const startedAt = Date.now();
  const restLeft = (model) => Math.max(0, (resting.get(model) || 0) - startedAt);
  const queue = [...(await geminiModels())].sort((a, b) => restLeft(a) - restLeft(b));
  const failures = [];
  for (const model of queue) {
    const timeLeft = startedAt + GEMINI_BUDGET_MS - Date.now();
    if (timeLeft < MIN_CALL_MS) break;
    try {
      const text = await callGeminiModel(model, opts, Math.min(TIMEOUT_MS, timeLeft));
      resting.delete(model);
      if (failures.length) logger.warn(`Gemini: used ${model} (failed first: ${listFailures(failures)})`);
      return { text, model };
    } catch (err) {
      failures.push({ model, err });
      resting.set(model, Date.now() + (err.status === 404 ? MODEL_LIST_TTL_MS : REST_MS));
    }
  }

  const temporary = failures.map((f) => f.err).filter(isTemporary);
  const main = temporary[0] || failures[0].err;
  let { status } = main;
  let retryAfterMs = 0;
  if (temporary.length) {
    status = temporary.every(isRateLimited) ? 429 : 503;
    // Only wait once every model has been asked, and then at least as long as Google says.
    if (failures.length === queue.length) retryAfterMs = Math.max(ALL_BUSY_WAIT_MS, Math.min(...temporary.map((e) => e.retryAfterMs)));
  }
  throw new ProviderError('gemini', `${main.message} (tried ${listFailures(failures)})`, { status, retryAfterMs });
}

const listFailures = (failures) => failures.map((f) => `${f.model}: ${f.err.status || 'no answer'}`).join(', ');

async function callGeminiModel(model, { system, prompt, json, temperature = 0.2 }, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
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
    if (!response.text) throw new ProviderError('gemini', 'Empty response', { status: 200 });
    return response.text;
  } catch (err) {
    if (err.name === 'AbortError') throw new ProviderError('gemini', `Timed out after ${Math.round(timeoutMs / 1000)}s`);
    throw toGeminiError(err);
  } finally {
    clearTimeout(timer);
  }
}

/** The SDK puts Google's whole JSON error in `message`: keep the readable part and any "retry in N s" hint. */
function toGeminiError(err) {
  if (err instanceof ProviderError) return err;
  let body = {};
  try {
    body = JSON.parse(err.message).error || {};
  } catch {
    /* not JSON: a network error */
  }
  const retryInfo = Array.isArray(body.details) && body.details.find((d) => /RetryInfo$/.test(d?.['@type']));
  return new ProviderError('gemini', String(body.message || err.message || 'Request failed').slice(0, 300), {
    status: err.status || 0,
    retryAfterMs: Math.ceil(parseFloat(retryInfo?.retryDelay) || 0) * 1000,
  });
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
 * @returns {{ text, provider, model }}
 */
async function complete({ system, prompt, json = false, temperature }) {
  const providers = availableProviders();
  if (providers.length === 0) {
    const err = new Error('No AI provider configured (set OPENROUTER_API_KEY or GEMINI_API_KEY)');
    err.code = 'MISSING_CREDENTIAL';
    throw err;
  }
  const failures = [];
  for (const p of providers) {
    try {
      const { text, model } = await p.call({ system, prompt, json, temperature });
      return { text, provider: p.name, model };
    } catch (err) {
      failures.push(err);
    }
  }
  const err = new Error(`All AI providers failed: ${failures.map((f) => `${f.provider}: ${f.message}`).join('; ')}`);
  // If any provider may recover, let the recovery agent wait as long as it needs and retry.
  const temporary = failures.filter(isTemporary);
  if (temporary.length === 0) {
    err.code = 'API_FAILURE';
  } else {
    err.code = temporary.every(isRateLimited) ? 'RATE_LIMIT' : 'TRANSIENT';
    err.retryAfterMs = Math.max(...temporary.map((f) => f.retryAfterMs));
  }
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
- Always keep ".output" in templates: write {{n1.output.category}}, never {{n1.category}}.
- ai.summarize, ai.classify and ai.extractFields read the original content, e.g. {{trigger.output.body}}, not another AI node's output, unless the request asks for that.
- Give each extracted field its own sheet column, and never deliver a category without the text it describes.
- json fields are JSON strings, e.g. "[\\"{{n1.output.fields.amount}}\\"]".
- For logic.condition, edges leaving it must set sourceHandle to "true" or "false".
- Prefer the fewest nodes that fully satisfy the request.

Respond with ONLY a JSON object of this shape:
{"name": string (max 60 chars), "description": string, "tags": string[],
 "nodes": [{"id": string, "nodeType": string, "label": string, "config": object}],
 "edges": [{"source": string, "target": string, "sourceHandle": "true" | "false" | null}]}`;

/** Reads the one JSON object a reply should contain; some models wrap it in a list or in prose. */
function extractJson(text) {
  const trimmed = String(text).trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try {
    const value = JSON.parse(trimmed);
    return Array.isArray(value) && value.length === 1 ? value[0] : value;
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
  nodes.forEach(({ data }) => {
    Object.keys(data.config).forEach((name) => {
      data.config[name] = addMissingOutput(data.config[name], ids);
    });
  });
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
      const { text } = await provider.call({ system: SYSTEM_PROMPT, prompt, json: true });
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
  const { text, provider, model } = await complete(spec);
  try {
    return { ...spec.parse(text), _provider: provider, _model: model };
  } catch (e) {
    const err = new Error(`${provider} returned an unreadable response: ${e.message}`);
    err.code = 'API_FAILURE';
    throw err;
  }
}

module.exports = { generateWorkflow, complete, runTask, availableProviders };
