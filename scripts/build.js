// 1. Reads gate ranges from the Excel file (when present) and saves them to data/*.json,
//    the files the Cloudflare Worker and GitHub Actions use (the Excel file is not committed).
// 2. Builds the GitHub Pages copy of the page into ./site. The values and the API come from the
//    Cloudflare Worker (API_ORIGIN in lib/sites.js), which changes them every 5 minutes on the clock.
'use strict';

const fs = require('fs');
const path = require('path');
const { loadSiteGates } = require('../lib/igate');
const { SITES, ROOT, API_ORIGIN } = require('../lib/sites');

const OUT = path.join(ROOT, 'site');

function main() {
  const origin = process.env.API_ORIGIN || API_ORIGIN || '';
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, '.nojekyll'), '');
  const page = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8')
    .replace('<meta name="api-base" content="">', `<meta name="api-base" content="${origin.replace(/\/?$/, '/')}">`);

  for (const site of SITES) {
    const sd = loadSiteGates(site);
    if (sd.from === 'xlsx') {
      fs.writeFileSync(path.join(ROOT, site.json), JSON.stringify({ ...sd.meta, gates: sd.raw }, null, 2) + '\n');
    }
    console.log(`${site.title}: ${sd.gates.length} ประตูจาก ${sd.from === 'xlsx' ? site.xlsx : site.json}${sd.meta.pending ? ' (รอข้อมูลจริง)' : ''}`);
    fs.writeFileSync(path.join(OUT, site.page), page);
  }
  console.log(`สร้างเว็บใน site/ แล้ว (API: ${origin || 'ยังไม่ได้ตั้ง API_ORIGIN'})`);
}

main();
