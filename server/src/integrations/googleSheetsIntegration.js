const { GoogleIntegration, USERINFO_URL } = require('./googleBase');
const { StepError } = require('../utils/StepError');

const API = 'https://sheets.googleapis.com/v4/spreadsheets';

// The signs OWASP lists for "CSV injection" (the wide ones are typed on Japanese keyboards), also when spaces
// or invisible characters come first.
const FORMULA_START = /^[\s\p{C}]*[=+\-@＝＋－＠]/u;
// -5, -12.50, -₹1,200 or -5%: only digits and separators, so there is nothing to run.
const NEGATIVE_NUMBER = /^\s*-[\s.\p{Sc}]*\d[\d\s.,%\p{Sc}]*$/u;

/**
 * Google reads a cell as if the user had typed it: text from an email could run as a formula, and a phone
 * number would lose its plus sign. An apostrophe in front, which Sheets does not show, keeps it plain text.
 */
function plainText(cell) {
  const risky = typeof cell === 'string' && FORMULA_START.test(cell) && !NEGATIVE_NUMBER.test(cell);
  return risky ? `'${cell}` : cell;
}

/** Accepts a row array, an array of rows, a single value, or a JSON string of those. */
function toRows(values) {
  let v = values;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      v = [v];
    }
  }
  if (!Array.isArray(v)) v = [v];
  if (v.length === 0) throw new StepError('MISSING_FIELDS', 'Row values are empty');
  const rows = Array.isArray(v[0]) ? v : [v];
  return rows.map((row) => row.map((cell) => plainText(cell !== null && typeof cell === 'object' ? JSON.stringify(cell) : cell ?? '')));
}

/** Pulls the ID out of a full spreadsheet URL if one was pasted. */
function spreadsheetId(value) {
  const s = String(value || '').trim();
  const m = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  const id = m ? m[1] : s;
  if (!/^[a-zA-Z0-9-_]{10,}$/.test(id)) throw new StepError('MISSING_FIELDS', `"${s}" is not a valid spreadsheet ID`);
  return id;
}

/**
 * Google adds a row under the last block of filled cells, and an empty cell can split a row into two blocks: the
 * next row would then start in the middle. Searching only column A keeps every row at the left. The quotes are
 * for names like Q1, which is also a cell. A step can name a range itself (Sheet1!C:C) to start somewhere else.
 */
function appendRange(sheetName) {
  const name = String(sheetName || 'Sheet1');
  const isRange = /^'|!./.test(name);
  return isRange ? name : `'${name.replace(/'/g, "''")}'!A:A`;
}

class GoogleSheetsIntegration extends GoogleIntegration {
  constructor() {
    super({ id: 'google-sheets', label: 'Google Sheets', scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
  }

  async testConnection(credentials) {
    const user = await this.request(USERINFO_URL, { headers: this.auth(credentials) });
    return { ok: true, accountLabel: user.email };
  }

  async execute(action, config, credentials) {
    if (action === 'appendRow') {
      const id = spreadsheetId(config.spreadsheetId);
      const range = encodeURIComponent(appendRange(config.sheetName));
      const res = await this.request(`${API}/${id}/values/${range}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, {
        method: 'POST',
        headers: this.auth(credentials),
        json: { values: toRows(config.values) },
      });
      return { updatedRange: res.updates?.updatedRange || null, updatedRows: res.updates?.updatedRows ?? 0 };
    }

    if (action === 'readRange') {
      const id = spreadsheetId(config.spreadsheetId);
      const res = await this.request(`${API}/${id}/values/${encodeURIComponent(String(config.range))}`, { headers: this.auth(credentials) });
      const values = res.values || [];
      return { values, rowCount: values.length };
    }

    return super.execute(action, config, credentials);
  }
}

module.exports = { GoogleSheetsIntegration, toRows, spreadsheetId };
