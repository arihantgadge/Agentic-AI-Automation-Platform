/**
 * Validation agent: checks a node's resolved inputs before it runs and its output after.
 * Pure: no I/O.
 */
const { StepError } = require('../utils/StepError');

const isEmpty = (v) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

/**
 * @param def node catalog definition
 * @param config config after template resolution (json fields already parsed)
 * @param unresolved template references that could not be resolved
 */
function validateInputs(def, config, unresolved = []) {
  const missingFields = def.configSchema.filter((f) => f.required && isEmpty(config[f.name])).map((f) => f.name);
  const problems = [];
  def.configSchema.forEach((f) => {
    const v = config[f.name];
    if (isEmpty(v)) return;
    if (f.type === 'number' && !Number.isFinite(Number(v))) problems.push(`${f.name} must be a number`);
    if (f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v).trim())) problems.push(`${f.name} must be an email address`);
    if (f.type === 'select' && f.options && !f.options.includes(v)) problems.push(`${f.name} must be one of ${f.options.join(', ')}`);
  });
  return {
    valid: missingFields.length === 0 && problems.length === 0,
    missingFields,
    problems,
    unresolved,
  };
}

function validateOutputs(def, output) {
  if (!output || typeof output !== 'object') {
    return { valid: false, missingFields: def.outputs };
  }
  const missingFields = def.outputs.filter((key) => !Object.prototype.hasOwnProperty.call(output, key));
  return { valid: missingFields.length === 0, missingFields };
}

/** Throws a MISSING_FIELDS StepError describing a failed check. */
function fail(stage, def, result) {
  const parts = [];
  if (result.missingFields?.length) parts.push(`missing ${result.missingFields.join(', ')}`);
  if (result.problems?.length) parts.push(result.problems.join('; '));
  if (result.unresolved?.length) parts.push(`unresolved ${result.unresolved.join(', ')}`);
  throw new StepError(
    'MISSING_FIELDS',
    `${stage === 'input' ? 'Input' : 'Output'} check failed for "${def.label}": ${parts.join('; ')}`,
    result
  );
}

module.exports = { validateInputs, validateOutputs, fail };
