// Shared iGate logic: read gate ranges from the Excel file and generate
// simulated telemetry (same rules as the "app script" sheet).
// Used by server.js (local server) and scripts/build.js (GitHub Pages build).
'use strict';

const fs = require('fs');
const zlib = require('zlib');

const DECIMALS = 2;
const { parseMGateRows, enrichMGate, mgateReading, mgateDataset, DEFAULT_STEPS } = require('./mgate');

// ISO 8601 timestamp in Thai time (UTC+07:00), e.g. 2026-12-22T16:45:00.000+07:00
function thaiTimestamp(date = new Date()) {
  return new Date(date.getTime() + 7 * 3600e3).toISOString().replace('Z', '+07:00');
}

// ---------- minimal .xlsx (zip) reader ----------

function readZipEntries(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('ไฟล์ไม่ใช่ .xlsx (ไม่พบ zip directory)');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries = {};
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('zip directory เสียหาย');
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOff = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    entries[name] = { method, compSize, localOff };
    p += 46 + nameLen + extraLen + commentLen;
  }
  return (name) => {
    const e = entries[name];
    if (!e) return null;
    const lh = e.localOff;
    const start = lh + 30 + buf.readUInt16LE(lh + 26) + buf.readUInt16LE(lh + 28);
    const data = buf.subarray(start, start + e.compSize);
    if (e.method === 0) return data.toString('utf8');
    if (e.method === 8) return zlib.inflateRawSync(data).toString('utf8');
    throw new Error('zip compression method ' + e.method + ' ไม่รองรับ');
  };
}

function decodeXml(s) {
  return s
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&');
}

function textOf(xml) {
  let out = '';
  const re = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
  let m;
  while ((m = re.exec(xml))) out += m[1];
  return decodeXml(out);
}

function attr(attrs, name) {
  const m = new RegExp('\\b' + name + '="([^"]*)"').exec(attrs);
  return m ? decodeXml(m[1]) : null;
}

function colIndex(ref) {
  const letters = /^[A-Z]+/.exec(ref)[0];
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function readSheetRows(xlsxPath, sheetName) {
  const read = readZipEntries(fs.readFileSync(xlsxPath));

  const sharedXml = read('xl/sharedStrings.xml') || '';
  const shared = [];
  const siRe = /<si>([\s\S]*?)<\/si>/g;
  let m;
  while ((m = siRe.exec(sharedXml))) shared.push(textOf(m[1]));

  const wb = read('xl/workbook.xml');
  const rels = read('xl/_rels/workbook.xml.rels');
  let target = null;
  const sheetRe = /<sheet\b([^>]*)\/?>/g;
  while ((m = sheetRe.exec(wb))) {
    const rid = attr(m[1], 'r:id');
    if (attr(m[1], 'name') === sheetName) { target = rid; break; }
  }
  if (!target) return null; // no sheet with that name
  const relRe = /<Relationship\b([^>]*)\/?>/g;
  let sheetPath = null;
  while ((m = relRe.exec(rels))) {
    if (attr(m[1], 'Id') === target) {
      const t = attr(m[1], 'Target');
      sheetPath = t.startsWith('/') ? t.slice(1) : 'xl/' + t;
    }
  }
  const sheetXml = read(sheetPath);

  // rows[i] is spreadsheet row i + 1 (empty rows stay as holes)
  const rows = [];
  const rowRe = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g;
  while ((m = rowRe.exec(sheetXml))) {
    const rowNum = Number(attr(m[1], 'r')) || rows.length + 1;
    const content = m[2] || '';
    const row = [];
    const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let c;
    while ((c = cellRe.exec(content))) {
      const ref = attr(c[1], 'r');
      const type = attr(c[1], 't');
      const inner = c[2] || '';
      const v = /<v>([\s\S]*?)<\/v>/.exec(inner);
      let value = null;
      if (type === 's' && v) value = shared[Number(v[1])];
      else if (type === 'inlineStr') value = textOf(inner);
      else if (type === 'str' && v) value = decodeXml(v[1]);
      else if (type === 'b' && v) value = v[1] === '1';
      else if (v) value = Number(v[1]);
      row[colIndex(ref)] = value;
    }
    rows[rowNum - 1] = row;
  }
  return rows;
}

// ---------- gate config from the Excel sheet ----------

const COLUMNS = [
  ['gate_name', /^gate_?name/i],
  ['min_uswl', /^min_?us/i],
  ['max_uswl', /^max_?us/i],
  ['min_delta_h', /^min_?delta/i],
  ['max_delta_h', /^max_?delta/i],
  ['dswl', /^dswl/i],
  ['min_gate_opening1', /^min_?gate_?open+ing_?1/i],
  ['max_gate_opening1', /^max_?gate_?open+ing_?1/i],
  ['min_gate_opening2', /^min_?gate_?open+ing_?2/i],
  ['max_gate_opening2', /^max_?gate_?open+ing_?2/i],
];

const round = (v, d = DECIMALS) => Math.round(v * 10 ** d) / 10 ** d;
const toNum = (v) => (typeof v === 'number' && Number.isFinite(v) ? round(v, 4) : null);

function loadGatesFromXlsx(xlsxPath, sheetName) {
  const rows = readSheetRows(xlsxPath, sheetName);
  if (!rows) throw new Error(`ไม่พบชีต "${sheetName}" ใน ${xlsxPath}`);
  const header = rows[0] || [];
  const idx = {};
  COLUMNS.forEach(([key, re], fallback) => {
    const found = header.findIndex((h) => typeof h === 'string' && re.test(h.trim()));
    idx[key] = found >= 0 ? found : fallback;
  });

  const gates = [];
  for (const r of rows.slice(1)) {
    if (!r) continue;
    const name = String(r[idx.gate_name] ?? '').trim();
    if (!name) continue;
    const g = {
      gate_name: name,
      min_uswl: toNum(r[idx.min_uswl]),
      max_uswl: toNum(r[idx.max_uswl]),
      min_delta_h: toNum(r[idx.min_delta_h]),
      max_delta_h: toNum(r[idx.max_delta_h]),
      min_gate_opening1: toNum(r[idx.min_gate_opening1]),
      max_gate_opening1: toNum(r[idx.max_gate_opening1]),
      min_gate_opening2: toNum(r[idx.min_gate_opening2]),
      max_gate_opening2: toNum(r[idx.max_gate_opening2]),
    };
    // DSWL = USWL - Delta(H): the column is empty in Excel, so derive its range.
    g.min_dswl = g.min_uswl != null && g.max_delta_h != null ? round(g.min_uswl - g.max_delta_h, 4) : null;
    g.max_dswl = g.max_uswl != null && g.min_delta_h != null ? round(g.max_uswl - g.min_delta_h, 4) : null;
    g.gate_count = g.min_gate_opening2 != null || g.max_gate_opening2 != null ? 2 : 1;
    gates.push(g);
  }
  return gates;
}

// ---------- telemetry generation (same rules as the Apps Script) ----------

function randRange(min, max) {
  let lo = Number(min);
  let hi = Number(max);
  if (!Number.isFinite(lo)) lo = 0;
  if (!Number.isFinite(hi)) hi = lo;
  if (lo > hi) [lo, hi] = [hi, lo];
  return round(lo + Math.random() * (hi - lo));
}

// A gate without ranges yet (e.g. mGate awaiting real data) gets no values.
function isPending(g) {
  if (g.kind === 'mgate') return g.pending === true;
  return g.pending === true || g.min_uswl == null || g.max_uswl == null || g.min_delta_h == null || g.max_delta_h == null;
}

function generateReadings(gates, timestamp = thaiTimestamp(), steps = DEFAULT_STEPS) {
  const uswlOf = new Map(); // for mGate gates that share a USWL (same_uswl_as)
  return gates.map((g) => {
    if (g.kind === 'mgate') {
      const r = mgateReading(g, steps, timestamp, g.same_uswl_as ? uswlOf.get(g.same_uswl_as) ?? null : null);
      if (r.uswl != null) uswlOf.set(g.gate_name, r.uswl);
      return r;
    }
    if (isPending(g)) {
      return {
        timestamp, gate_name: g.gate_name, gate_count: g.gate_count ?? null, pending: true,
        uswl: null, delta_h: null, dswl: null, gate_opening1: null, gate_opening2: null,
      };
    }
    const uswl = randRange(g.min_uswl, g.max_uswl);
    const delta_h = randRange(g.min_delta_h, g.max_delta_h);
    return {
      timestamp,
      gate_name: g.gate_name,
      gate_count: g.gate_count,
      uswl,
      delta_h,
      dswl: round(uswl - delta_h),
      gate_opening1: randRange(g.min_gate_opening1, g.max_gate_opening1),
      gate_opening2: g.gate_count >= 2
        ? randRange(g.min_gate_opening2 ?? g.min_gate_opening1, g.max_gate_opening2 ?? g.max_gate_opening1)
        : null,
    };
  });
}

// Ranges for one site: from its Excel file if present, else from its JSON file.
// Returns gates (what the page/API use), raw (what is saved to the JSON file) and steps.
function loadSiteGates(site) {
  // mGate shares the workbook; an older copy without the "mGate" sheet falls back to the JSON
  const sheetRows = site.kind === 'mgate' && fs.existsSync(site.xlsx) ? readSheetRows(site.xlsx, site.sheet) : null;
  const fromXlsx = site.kind === 'mgate' ? sheetRows != null : fs.existsSync(site.xlsx);
  const data = fromXlsx ? {} : JSON.parse(fs.readFileSync(site.json, 'utf8'));

  if (site.kind === 'mgate') {
    const steps = { ...DEFAULT_STEPS, ...site.steps, ...data.steps };
    const raw = fromXlsx ? parseMGateRows(sheetRows) : data.gates;
    for (const [lead, ...others] of site.shared_uswl || []) {
      for (const g of raw) if (others.includes(g.gate_name)) g.same_uswl_as = lead;
    }
    for (const g of raw) if (site.structures?.[g.gate_name]) g.structure = site.structures[g.gate_name];
    const gates = raw.map((g) => enrichMGate(g, steps));
    const pending = Boolean(data.pending) || gates.every(isPending);
    return { from: fromXlsx ? 'xlsx' : 'json', pending, note: data.note, gates, raw, steps };
  }

  const gates = fromXlsx ? loadGatesFromXlsx(site.xlsx, site.sheet) : data.gates;
  const pending = fromXlsx ? false : Boolean(data.pending) || gates.every(isPending);
  return { from: fromXlsx ? 'xlsx' : 'json', pending, note: data.note, gates, raw: gates, steps: null };
}

module.exports = { thaiTimestamp, loadGatesFromXlsx, loadSiteGates, generateReadings, isPending, mgateDataset };
