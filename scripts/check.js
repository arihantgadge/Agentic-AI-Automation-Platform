#!/usr/bin/env node
/**
 * Everything to check before a push, in one go: server tests, client build, page sizes, known
 * vulnerabilities and committed secrets.
 *   node scripts/check.js          all checks
 *   node scripts/check.js --quick  without the client build
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const quick = process.argv.includes('--quick');
/** Largest "First Load JS" per page, in kB. Raise a number only on purpose. */
const PAGE_LIMITS = { '/': 140, '/dashboard': 195, '/executions': 195, '/workflows': 210, '/workflows/[id]': 310, '/workflows/builder': 305 };

function run(command, folder = '.') {
  // One string with a shell, because npm is a .cmd file on Windows.
  const result = spawnSync(command, { cwd: path.join(ROOT, folder), shell: true, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' } });
  return { ok: result.status === 0, output: `${result.stdout || ''}${result.stderr || ''}` };
}

const lastLines = (text, count = 40) => text.trim().split('\n').slice(-count).join('\n');

function serverTests() {
  const { ok, output } = run('npm test', 'server');
  const count = (name) => Number(output.match(new RegExp(`^(?:#|ℹ) ${name} (\\d+)`, 'm'))?.[1] || 0);
  return { ok, note: `${count('pass')} passed, ${count('fail')} failed`, output: output.split('\n').filter((l) => /^\s*(not ok|✖)|DownloadError/.test(l)).join('\n') };
}

function clientBuild() {
  const { ok, output } = run('npm run build', 'client');
  if (!ok) return { ok, note: 'the build failed', output: lastLines(output) };
  const tooBig = [];
  Object.entries(PAGE_LIMITS).forEach(([page, limit]) => {
    const row = output.split('\n').find((line) => line.split(/\s+/).includes(page));
    const size = Number(row?.match(/([\d.]+) kB\s*$/)?.[1]);
    if (!size) tooBig.push(`${page}: size not found in the build output`);
    else if (size > limit) tooBig.push(`${page}: ${size} kB, limit ${limit} kB`);
  });
  return { ok: tooBig.length === 0, note: tooBig.length ? 'a page became too heavy' : 'built, page sizes within limits', output: tooBig.join('\n') };
}

function audit(folder) {
  const { ok, output } = run('npm audit --omit=dev --audit-level=high', folder);
  return { ok, note: ok ? 'nothing serious known' : 'see below (try "npm audit fix")', output: lastLines(output) };
}

function secrets() {
  const files = run('git ls-files -co --exclude-standard').output.split('\n').filter(Boolean);
  const patterns = [/\bsk-or-v1-[a-f0-9]{32,}/, /\bAIza[\w-]{35}/, /\bxox[bp]-\d+-[\w-]{20,}/, /\bghp_\w{36}/, /mongodb(\+srv)?:\/\/[^\s:/<>]+:[^\s@<>]{6,}@(?!localhost|127\.)/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/];
  const found = files.filter((file) => {
    if (/(^|\/)\.env(\.(?!example)[\w.]+)?$/.test(file)) return true;
    const full = path.join(ROOT, file);
    if (file === 'scripts/check.js' || !fs.existsSync(full) || fs.statSync(full).size > 1e6) return false;
    const text = fs.readFileSync(full, 'utf8');
    return text.split('\n').some((line) => !/PASSWORD|xxxxx/.test(line) && patterns.some((p) => p.test(line))); // skip examples in the docs
  });
  return { ok: found.length === 0, note: found.length ? 'remove these, and replace the keys' : 'none found', output: found.join('\n') }; // names only, never the secret
}

const checks = [
  ['Secrets in the code', secrets],
  ['Server packages', () => audit('server')],
  ['Client packages', () => audit('client')],
  ['Server tests', serverTests],
  ...(quick ? [] : [['Client build', clientBuild]]),
];

let failed = 0;
checks.forEach(([name, check]) => {
  const { ok, note, output } = check();
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(20)} ${note}`);
  if (!ok) {
    failed += 1;
    if (output) console.log(output.replace(/^/gm, '      '));
  }
});
console.log(failed ? `\n${failed} of ${checks.length} checks failed` : '\nReady to push');
process.exit(failed ? 1 : 0);
