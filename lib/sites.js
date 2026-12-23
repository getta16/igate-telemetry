// Gate groups served by the site. Each has its own page, API prefix and data source.
// Ranges come from the Excel file when it exists locally, otherwise from the JSON file
// (the JSON is what GitHub Actions uses, since the Excel files are not committed).
'use strict';

// Paths are relative to the project folder (no Node APIs here: the Cloudflare Worker imports this file).
const ROOT = typeof __dirname === 'string' ? require('path').join(__dirname, '..') : '';

const SITES = [
  {
    id: 'igate',
    title: 'iGate',
    page: 'index.html',
    api: 'api',                       // api/gates.json, api/telemetry.json, ...
    xlsx: 'iGateTelemetry.xlsx',
    sheet: 'iGateTelemerty',
    json: 'data/gates.json',
  },
  {
    id: 'mgate',
    kind: 'mgate',                    // rules from the mGate Apps Script (lib/mgate.js)
    title: 'mGate',
    page: 'mgate.html',
    api: 'api/mgate',                 // api/mgate/gates.json, api/mgate/telemetry.json, api/mgate/dataset.json, ...
    xlsx: 'iGateTelemetry.xlsx', // same workbook, "mGate" sheet: title row, header row, data from row 3, A–L
    sheet: 'mGate',
    json: 'data/mgates.json',
    // generation steps (STEP_USWL, STEP_DELTA, STEP_DSWL, STEP_GO1 in the script);
    // data/mgates.json may override them with a "steps" object
    steps: { uswl: 0.5, delta_h: 0.25, dswl: 0.5, go1: 0.5 },
    // Min_Go1 for every mGate that has openings (replaces the sheet's Min_Go1)
    min_go1: 0.1,
    // criteria 1 under the mGate table: "mGate 1 and 2 use the same USWL" (first gate leads)
    shared_uswl: [['mGate1', 'mGate2']],
    // structure drawn on the page (sketch: both at the same dam / reservoir); other gates are 'gate'
    //   dam_outlet  = outlet pipe under the dam, valve at the downstream end (Go1 = valve opening)
    //   rubber_weir = overflow weir with an inflatable rubber tube that sets the storage level
    structures: { mGate1: 'dam_outlet', mGate2: 'rubber_weir' },
  },
];

// Where the live API runs (the Cloudflare Worker). The GitHub Pages copy of the page reads from it.
const API_ORIGIN = 'https://igate-telemetry.igate-telemetry.workers.dev';

module.exports = { SITES, ROOT, API_ORIGIN };
