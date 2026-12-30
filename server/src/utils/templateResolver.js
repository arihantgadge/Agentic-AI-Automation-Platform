/**
 * Resolves {{nodeId.output.path}} templates against previous node outputs.
 * - A string that is exactly one template resolves to the raw value (object, number, ...).
 * - Templates inside longer text are stringified in place.
 * - Unresolvable references become "" and are reported in `missing`.
 * - Other text in {{ }} can be meant for another service, so it stays as it is. It is reported too, because
 *   usually it is a typing mistake.
 * A path may contain spaces, since a field can be called "ring size".
 */
const TEMPLATE = /\{\{\s*([\w-]+)\.output(?:\.([^{}]*[^{}\s]))?\s*\}\}/g;
const WHOLE = /^\{\{\s*([\w-]+)\.output(?:\.([^{}]*[^{}\s]))?\s*\}\}$/;
const PLACEHOLDER = /\{\{[^{}]+\}\}/g;

function getPath(obj, path) {
  if (!path) return obj;
  return path
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter(Boolean)
    .reduce((acc, key) => (acc === undefined || acc === null ? undefined : acc[key]), obj);
}

function lookup(context, nodeId, path, missing) {
  if (!Object.prototype.hasOwnProperty.call(context, nodeId)) {
    missing.push(`${nodeId}.output${path ? `.${path}` : ''}`);
    return undefined;
  }
  const value = getPath(context[nodeId], path);
  if (value === undefined) missing.push(`${nodeId}.output${path ? `.${path}` : ''}`);
  return value;
}

function stringify(value) {
  if (value === undefined || value === null) return '';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

function resolveString(str, context, missing) {
  missing.push(...(str.match(PLACEHOLDER) || []).filter((text) => !WHOLE.test(text)));
  const whole = str.match(WHOLE);
  if (whole) {
    const v = lookup(context, whole[1], whole[2], missing);
    return v === undefined ? '' : v;
  }
  return str.replace(TEMPLATE, (_m, nodeId, path) => stringify(lookup(context, nodeId, path, missing)));
}

function resolveDeep(value, context, missing) {
  if (typeof value === 'string') return resolveString(value, context, missing);
  if (Array.isArray(value)) return value.map((v) => resolveDeep(v, context, missing));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolveDeep(v, context, missing)]));
  }
  return value;
}

/** Template references used in a value, as "nodeId" strings. */
function referencedNodes(value) {
  const ids = new Set();
  const visit = (v) => {
    if (typeof v === 'string') [...v.matchAll(TEMPLATE)].forEach((m) => ids.add(m[1]));
    else if (Array.isArray(v)) v.forEach(visit);
    else if (v && typeof v === 'object') Object.values(v).forEach(visit);
  };
  visit(value);
  return [...ids];
}

/**
 * AI models sometimes shorten {{n1.output.category}} to {{n1.category}}, which would reach the sheet
 * or the next AI step as plain text. Puts ".output" back, but only for ids that are steps in this workflow.
 */
function addMissingOutput(text, nodeIds) {
  if (typeof text !== 'string') return text;
  return text.replace(/\{\{\s*([\w-]+)\.(?!output(?:[.\s[}]|$))([^{}]*[^{}\s])\s*\}\}/g, (match, id, path) =>
    nodeIds.has(id) ? `{{${id}.output.${path}}}` : match
  );
}

module.exports = { resolveDeep, resolveString, referencedNodes, addMissingOutput };
