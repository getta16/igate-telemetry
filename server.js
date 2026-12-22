// Local iGate / mGate Telemetry server: same pages and the same JSON URLs as the
// GitHub Pages build (see lib/sites.js), but values are regenerated in-process.
// No npm dependencies.
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { thaiTimestamp, loadSiteGates, generateReadings, isPending, mgateDataset } = require('./lib/igate');
const { SITES } = require('./lib/sites');

const PORT = Number(process.env.PORT) || 3000;
const INTERVAL_SEC = Number(process.env.GENERATE_INTERVAL_SEC) || 15 * 60; // every 15 minutes
const HISTORY_LIMIT = 100;
const PUBLIC_DIR = path.join(__dirname, 'public');

// ---------- per-site state (ranges reloaded when the Excel / JSON file changes) ----------

const state = new Map(SITES.map((s) => [s.id, { gates: [], raw: [], steps: null, meta: {}, mtime: null, error: null, latest: [], history: new Map() }]));

function sourceMtime(site) {
  for (const f of [site.xlsx, site.json]) {
    try { return `${f}:${fs.statSync(f).mtimeMs}`; } catch { /* try next */ }
  }
  return null;
}

function refreshSite(site) {
  const st = state.get(site.id);
  const mtime = sourceMtime(site);
  if (mtime === st.mtime) return st;
  try {
    const { from, pending, note, gates, raw, steps } = loadSiteGates(site);
    st.gates = gates;
    st.raw = raw;
    st.steps = steps;
    st.meta = { site: site.id, source: from === 'xlsx' ? path.basename(site.xlsx) : 'pending', sheet: from === 'xlsx' ? site.sheet : null, unit: 'm', pending, ...(pending && note ? { note } : {}), ...(steps ? { steps } : {}) };
    st.mtime = mtime;
    st.error = null;
    console.log(`${site.title}: โหลด ${gates.length} ประตู${pending ? ' (รอข้อมูลจริง)' : ''}`);
  } catch (err) {
    st.error = err.message;
    console.error(`${site.title}: อ่านข้อมูลไม่ได้:`, err.message);
  }
  return st;
}

function generateAll() {
  const timestamp = thaiTimestamp();
  for (const site of SITES) {
    const st = refreshSite(site);
    st.latest = generateReadings(st.gates, timestamp, st.steps || undefined);
    for (const r of st.latest) {
      if (r.pending || r.generated === false) continue;
      const h = st.history.get(r.gate_name) || [];
      h.push(r);
      if (h.length > HISTORY_LIMIT) h.shift();
      st.history.set(r.gate_name, h);
    }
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

// rest: path after the site's API prefix, e.g. ['gates', 'iGate1']
function handleApi(req, res, site, rest) {
  if (req.method !== 'GET') return sendJson(res, 405, { error: 'method not allowed' });
  const [resource, name, sub] = rest;
  const st = refreshSite(site);

  if (resource === 'gates') {
    if (st.error && !st.gates.length) return sendJson(res, 500, { error: st.error });
    if (!name) return sendJson(res, 200, { ...st.meta, count: st.gates.length, gates: st.gates });
    const g = findGate(st.gates, name);
    return g ? sendJson(res, 200, { ...g, pending: isPending(g) }) : sendJson(res, 404, { error: `ไม่พบประตู ${name}` });
  }

  if (resource === 'telemetry') {
    if (!name) return sendJson(res, 200, { site: site.id, interval_sec: INTERVAL_SEC, unit: 'm', pending: st.meta.pending, telemetry: st.latest });
    const g = findGate(st.latest, name);
    if (!g) return sendJson(res, 404, { error: `ไม่พบประตู ${name}` });
    if (sub === 'history') return sendJson(res, 200, { gate_name: g.gate_name, history: st.history.get(g.gate_name) || [] });
    return sendJson(res, 200, g);
  }

  if (resource === 'dataset' && site.kind === 'mgate') {
    const pick = name ? st.raw.filter((g) => g.gate_name.toLowerCase() === decodeURIComponent(name).toLowerCase()) : st.raw;
    if (name && !pick.length) return sendJson(res, 404, { error: `ไม่พบประตู ${name}` });
    const rows = pick.flatMap((g) => (g.pending ? [] : mgateDataset(g, st.steps)));
    return name
      ? sendJson(res, 200, { gate_name: pick[0].gate_name, steps: st.steps, count: rows.length, rows })
      : sendJson(res, 200, { site: site.id, pending: st.meta.pending, steps: st.steps, count: rows.length, rows });
  }

  return sendJson(res, 404, { error: 'ไม่พบ endpoint นี้' });
}

function routeApi(req, res, parts) {
  // accept both /api/gates and /api/gates.json (the GitHub Pages form)
  parts = [...parts];
  parts[parts.length - 1] = parts[parts.length - 1].replace(/\.json$/i, '');
  // longest API prefix first, so api/mgate/... is not taken as api/<resource>
  const sites = [...SITES].sort((a, b) => b.api.length - a.api.length);
  for (const site of sites) {
    const prefix = site.api.split('/');
    if (prefix.every((p, i) => parts[i] === p)) return handleApi(req, res, site, parts.slice(prefix.length));
  }
  return sendJson(res, 404, { error: 'ไม่พบ endpoint นี้' });
}

function serveStatic(req, res, urlPath) {
  // every site page (index.html, mgate.html) is the same file; it picks its data from the URL
  const isPage = urlPath === '/' || SITES.some((s) => urlPath === '/' + s.page);
  const rel = isPage ? 'index.html' : urlPath.slice(1);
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
    if (parts[0] === 'api') return routeApi(req, res, parts);
    return serveStatic(req, res, urlPath);
  } catch (err) {
    console.error(err);
    return sendJson(res, 500, { error: err.message });
  }
});

generateAll();
setInterval(generateAll, INTERVAL_SEC * 1000);
server.listen(PORT, () => {
  console.log(`Telemetry: http://localhost:${PORT}  (iGate) และ http://localhost:${PORT}/mgate.html  (สุ่มค่าใหม่ทุก ${INTERVAL_SEC} วินาที)`);
});
