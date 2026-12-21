// Builds the static GitHub Pages site into ./site:
//   index.html, api/gates.json, api/gates/{gate}.json,
//   api/telemetry.json, api/telemetry/{gate}.json, api/telemetry/{gate}/history.json
//
// Gate ranges come from iGateTelemetry.xlsx when it is present (and are saved
// to data/gates.json), otherwise from data/gates.json (as in GitHub Actions).
// Set PAGES_URL to the live site to carry the telemetry history forward.
'use strict';

const fs = require('fs');
const path = require('path');
const { loadGatesFromXlsx, generateReadings } = require('../lib/igate');

const ROOT = path.join(__dirname, '..');
const XLSX_PATH = process.env.XLSX_PATH || path.join(ROOT, 'iGateTelemetry.xlsx');
const SHEET_NAME = process.env.SHEET_NAME || 'iGateTelemerty';
const GATES_JSON = path.join(ROOT, 'data', 'gates.json');
const OUT = path.join(ROOT, 'site');
const INTERVAL_SEC = 15 * 60;
const HISTORY_LIMIT = 100;

function writeJson(rel, body) {
  const file = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(body, null, 2) + '\n');
}

function loadGates() {
  if (fs.existsSync(XLSX_PATH)) {
    const gates = loadGatesFromXlsx(XLSX_PATH, SHEET_NAME);
    fs.mkdirSync(path.dirname(GATES_JSON), { recursive: true });
    fs.writeFileSync(GATES_JSON, JSON.stringify({ source: path.basename(XLSX_PATH), sheet: SHEET_NAME, unit: 'm', gates }, null, 2) + '\n');
    console.log(`อ่าน ${gates.length} ประตูจาก ${path.basename(XLSX_PATH)} และบันทึกลง data/gates.json`);
    return gates;
  }
  const { gates } = JSON.parse(fs.readFileSync(GATES_JSON, 'utf8'));
  console.log(`อ่าน ${gates.length} ประตูจาก data/gates.json`);
  return gates;
}

async function previousHistory(gateName) {
  const base = process.env.PAGES_URL;
  if (!base) return [];
  const url = new URL(`api/telemetry/${encodeURIComponent(gateName)}/history.json`, base.endsWith('/') ? base : base + '/');
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) return [];
    const body = await res.json();
    return Array.isArray(body.history) ? body.history : [];
  } catch {
    return [];
  }
}

async function main() {
  const gates = loadGates();
  const generatedAt = new Date().toISOString();
  const readings = generateReadings(gates, generatedAt);

  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'public', 'index.html'), path.join(OUT, 'index.html'));
  fs.writeFileSync(path.join(OUT, '.nojekyll'), '');

  writeJson('api/gates.json', { source: 'iGateTelemetry.xlsx', sheet: SHEET_NAME, unit: 'm', count: gates.length, gates });
  for (const g of gates) writeJson(`api/gates/${g.gate_name}.json`, g);

  writeJson('api/telemetry.json', { interval_sec: INTERVAL_SEC, unit: 'm', telemetry: readings });
  for (const r of readings) {
    writeJson(`api/telemetry/${r.gate_name}.json`, r);
    const history = [...(await previousHistory(r.gate_name)), r].slice(-HISTORY_LIMIT);
    writeJson(`api/telemetry/${r.gate_name}/history.json`, { gate_name: r.gate_name, history });
  }
  console.log(`สร้างเว็บใน site/ แล้ว (${generatedAt})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
