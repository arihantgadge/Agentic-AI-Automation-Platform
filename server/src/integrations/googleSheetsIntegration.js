const { GoogleIntegration, USERINFO_URL } = require('./googleBase');
const { StepError } = require('../utils/StepError');

const API = 'https://sheets.googleapis.com/v4/spreadsheets';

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
  return rows.map((row) => row.map((cell) => (cell !== null && typeof cell === 'object' ? JSON.stringify(cell) : cell ?? '')));
}

/** Pulls the ID out of a full spreadsheet URL if one was pasted. */
function spreadsheetId(value) {
  const s = String(value || '').trim();
  const m = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  const id = m ? m[1] : s;
  if (!/^[a-zA-Z0-9-_]{10,}$/.test(id)) throw new StepError('MISSING_FIELDS', `"${s}" is not a valid spreadsheet ID`);
  return id;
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
      const range = encodeURIComponent(String(config.sheetName || 'Sheet1'));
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
