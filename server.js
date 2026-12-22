// Local iGate / mGate Telemetry server: same pages and the same API as the Cloudflare Worker
// (lib/api.js), with ranges read from the Excel file (reloaded when it changes).
// Values change every 5 minutes on the clock. No npm dependencies.
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { loadSiteGates } = require('./lib/igate');
const { createApi, INTERVAL_SEC } = require('./lib/api');
const { SITES, ROOT } = require('./lib/sites');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');

// ---------- data (rebuilt when the Excel / JSON files change) ----------

let api = null;
let apiKey = null;

function sourceKey() {
  return SITES.map((s) => [s.xlsx, s.json].map((f) => {
    try { return fs.statSync(path.join(ROOT, f)).mtimeMs; } catch { return 0; }
  }).join(':')).join('|');
}

function currentApi() {
  const key = sourceKey();
  if (key !== apiKey) {
    const sites = SITES.map((site) => {
      const sd = loadSiteGates(site);
      console.log(`${site.title}: โหลด ${sd.gates.length} ประตูจาก ${sd.from === 'xlsx' ? site.xlsx : site.json}${sd.meta.pending ? ' (รอข้อมูลจริง)' : ''}`);
      return sd;
    });
    api = createApi(sites);
    apiKey = key;
  }
  return api;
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
  try {
    if (urlPath.split('/')[1] === 'api') {
      if (req.method !== 'GET') return sendJson(res, 405, { error: 'method not allowed' });
      const { status, body } = currentApi().handle(urlPath);
      return sendJson(res, status, body);
    }
    return serveStatic(req, res, urlPath);
  } catch (err) {
    console.error(err);
    return sendJson(res, 500, { error: err.message });
  }
});

currentApi();
server.listen(PORT, () => {
  console.log(`Telemetry: http://localhost:${PORT}  (iGate) และ http://localhost:${PORT}/mgate.html  (ค่าเปลี่ยนทุก ${INTERVAL_SEC / 60} นาทีตามนาฬิกา)`);
});
