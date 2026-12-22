// Builds the static GitHub Pages site into ./site. For every gate group in lib/sites.js:
//   {page}.html, {api}/gates.json, {api}/gates/{gate}.json,
//   {api}/telemetry.json, {api}/telemetry/{gate}.json, {api}/telemetry/{gate}/history.json
//
// Gate ranges come from the group's Excel file when it is present (and are saved to its
// data/*.json), otherwise from data/*.json (as in GitHub Actions).
// Set PAGES_URL to the live site to carry the telemetry history forward.
'use strict';

const fs = require('fs');
const path = require('path');
const { thaiTimestamp, loadSiteGates, generateReadings, isPending, mgateDataset } = require('../lib/igate');
const { SITES, ROOT } = require('../lib/sites');

const OUT = path.join(ROOT, 'site');
const INTERVAL_SEC = 15 * 60;
const HISTORY_LIMIT = 100;

function writeJson(rel, body) {
  const file = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(body, null, 2) + '\n');
}

async function previousHistory(site, gateName) {
  const base = process.env.PAGES_URL;
  if (!base) return [];
  const url = new URL(`${site.api}/telemetry/${encodeURIComponent(gateName)}/history.json`, base.endsWith('/') ? base : base + '/');
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) return [];
    const body = await res.json();
    return Array.isArray(body.history) ? body.history : [];
  } catch {
    return [];
  }
}

async function buildSite(site, generatedAt) {
  const { from, pending, note, gates, raw, steps } = loadSiteGates(site);
  const meta = {
    site: site.id,
    source: from === 'xlsx' ? path.basename(site.xlsx) : pending ? 'pending' : path.basename(site.xlsx),
    sheet: from === 'xlsx' || !pending ? site.sheet : null,
    unit: 'm',
    pending,
    ...(pending && note ? { note } : {}),
    ...(steps ? { steps } : {}),
  };
  if (from === 'xlsx') {
    fs.writeFileSync(site.json, JSON.stringify({ ...meta, gates: raw }, null, 2) + '\n');
  }
  console.log(`${site.title}: ${gates.length} ประตูจาก ${from === 'xlsx' ? path.basename(site.xlsx) : path.relative(ROOT, site.json)}${pending ? ' (รอข้อมูลจริง)' : ''}`);

  fs.copyFileSync(path.join(ROOT, 'public', 'index.html'), path.join(OUT, site.page));
  writeJson(`${site.api}/gates.json`, { ...meta, count: gates.length, gates });
  for (const g of gates) writeJson(`${site.api}/gates/${g.gate_name}.json`, { ...g, pending: isPending(g) });

  // mGate: the full dataset the Apps Script writes to "Generated_Data"
  if (site.kind === 'mgate') {
    const all = [];
    for (const g of raw) {
      const rows = g.pending ? [] : mgateDataset(g, steps);
      writeJson(`${site.api}/dataset/${g.gate_name}.json`, { gate_name: g.gate_name, steps, count: rows.length, rows });
      all.push(...rows);
    }
    writeJson(`${site.api}/dataset.json`, { site: site.id, pending, steps, count: all.length, rows: all });
  }

  const readings = generateReadings(gates, generatedAt, steps);
  writeJson(`${site.api}/telemetry.json`, { site: site.id, interval_sec: INTERVAL_SEC, unit: 'm', pending, telemetry: readings });
  for (const r of readings) {
    writeJson(`${site.api}/telemetry/${r.gate_name}.json`, r);
    const history = r.pending || r.generated === false ? [] : [...(await previousHistory(site, r.gate_name)), r].slice(-HISTORY_LIMIT);
    writeJson(`${site.api}/telemetry/${r.gate_name}/history.json`, { gate_name: r.gate_name, history });
  }
}

async function main() {
  const generatedAt = thaiTimestamp();
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, '.nojekyll'), '');
  for (const site of SITES) await buildSite(site, generatedAt);
  console.log(`สร้างเว็บใน site/ แล้ว (${generatedAt})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
