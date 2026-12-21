// Local iGate Telemetry server: same web page and the same JSON URLs as the
// GitHub Pages build (api/gates.json, api/telemetry.json, ...), but values are
// regenerated in-process. No npm dependencies.
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { loadGatesFromXlsx, generateReadings } = require('./lib/igate');

const PORT = Number(process.env.PORT) || 3000;
const XLSX_PATH = process.env.XLSX_PATH || path.join(__dirname, 'iGateTelemetry.xlsx');
const SHEET_NAME = process.env.SHEET_NAME || 'iGateTelemerty';
const INTERVAL_SEC = Number(process.env.GENERATE_INTERVAL_SEC) || 15 * 60; // every 15 minutes
const HISTORY_LIMIT = 100;
const PUBLIC_DIR = path.join(__dirname, 'public');

// ---------- gate config (reloaded when the Excel file changes) ----------

let gates = [];
let gatesMtime = 0;
let gatesError = null;

function refreshGatesIfChanged() {
  try {
    const mtime = fs.statSync(XLSX_PATH).mtimeMs;
    if (mtime === gatesMtime) return;
    gates = loadGatesFromXlsx(XLSX_PATH, SHEET_NAME);
    gatesMtime = mtime;
    gatesError = null;
    console.log(`โหลด ${gates.length} ประตูจาก ${path.basename(XLSX_PATH)}`);
  } catch (err) {
    gatesError = err.message;
    console.error('อ่าน Excel ไม่ได้:', err.message);
  }
}

// ---------- telemetry ----------

let latest = [];
const history = new Map(); // gate_name -> readings[]

function generateTelemetry() {
  refreshGatesIfChanged();
  latest = generateReadings(gates);
  for (const r of latest) {
    const h = history.get(r.gate_name) || [];
    h.push(r);
    if (h.length > HISTORY_LIMIT) h.shift();
    history.set(r.gate_name, h);
  }
}

// ---------- HTTP ----------

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

function sendJson(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body, null, 2));
}

function findGate(list, name) {
  const key = decodeURIComponent(name).toLowerCase();
  return list.find((g) => g.gate_name.toLowerCase() === key);
}

function handleApi(req, res, parts) {
  if (req.method !== 'GET') return sendJson(res, 405, { error: 'method not allowed' });
  // accept both /api/gates and /api/gates.json (the GitHub Pages form)
  const last = parts.length - 1;
  parts[last] = parts[last].replace(/\.json$/i, '');
  const [, resource, name, sub] = parts;

  if (resource === 'gates') {
    refreshGatesIfChanged();
    if (gatesError && !gates.length) return sendJson(res, 500, { error: gatesError });
    if (!name) return sendJson(res, 200, { source: path.basename(XLSX_PATH), sheet: SHEET_NAME, unit: 'm', count: gates.length, gates });
    const g = findGate(gates, name);
    return g ? sendJson(res, 200, g) : sendJson(res, 404, { error: `ไม่พบประตู ${name}` });
  }

  if (resource === 'telemetry') {
    if (!name) return sendJson(res, 200, { interval_sec: INTERVAL_SEC, unit: 'm', telemetry: latest });
    const g = findGate(latest, name);
    if (!g) return sendJson(res, 404, { error: `ไม่พบประตู ${name}` });
    if (sub === 'history') return sendJson(res, 200, { gate_name: g.gate_name, history: history.get(g.gate_name) || [] });
    return sendJson(res, 200, g);
  }

  return sendJson(res, 404, { error: 'ไม่พบ endpoint นี้' });
}

function serveStatic(req, res, urlPath) {
  const rel = urlPath === '/' ? 'index.html' : urlPath.slice(1);
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403);
    return res.end('forbidden');
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('not found');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  const urlPath = new URL(req.url, 'http://localhost').pathname;
  const parts = urlPath.split('/').filter(Boolean);
  try {
    if (parts[0] === 'api') return handleApi(req, res, parts);
    return serveStatic(req, res, urlPath);
  } catch (err) {
    console.error(err);
    return sendJson(res, 500, { error: err.message });
  }
});

generateTelemetry();
setInterval(generateTelemetry, INTERVAL_SEC * 1000);
server.listen(PORT, () => {
  console.log(`iGate Telemetry: http://localhost:${PORT}  (สุ่มค่าใหม่ทุก ${INTERVAL_SEC} วินาที)`);
});
