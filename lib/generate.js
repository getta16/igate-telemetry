// Pure telemetry generation shared by the local server (server.js), the GitHub Pages build
// and the Cloudflare Worker (worker/index.js). No Node APIs, so it bundles for the Worker.
'use strict';

const { downstreamOf, NO_FLOW } = require('./hydraulics');
const { enrichMGate, mgateReading, DEFAULT_STEPS } = require('./mgate');

const DECIMALS = 2;
const round = (v, d = DECIMALS) => Math.round(v * 10 ** d) / 10 ** d;

// ISO 8601 timestamp in Thai time (UTC+07:00), e.g. 2026-12-22T16:45:00.000+07:00
function thaiTimestamp(date = new Date()) {
  return new Date(date.getTime() + 7 * 3600e3).toISOString().replace('Z', '+07:00');
}

// Seeded random numbers (xmur3 hash + mulberry32): the same seed always gives the same values,
// so every 5-minute slot has fixed values that anyone can recompute, with no stored state.
function seededRng(seed) {
  let h = 1779033703 ^ seed.length;
  for (let k = 0; k < seed.length; k++) {
    h = Math.imul(h ^ seed.charCodeAt(k), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  let a = (h ^= h >>> 16) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- telemetry generation (USWL and opening are random, DSWL follows from them) ----------

function randRange(min, max, rng = Math.random) {
  let lo = Number(min);
  let hi = Number(max);
  if (!Number.isFinite(lo)) lo = 0;
  if (!Number.isFinite(hi)) hi = lo;
  if (lo > hi) [lo, hi] = [hi, lo];
  return round(lo + rng() * (hi - lo));
}

// A gate without ranges yet (e.g. mGate awaiting real data) gets no values.
function isPending(g) {
  if (g.kind === 'mgate') return g.pending === true;
  return g.pending === true || g.min_uswl == null || g.max_uswl == null || g.min_delta_h == null || g.max_delta_h == null;
}

function generateReadings(gates, timestamp = thaiTimestamp(), steps = DEFAULT_STEPS, rng = Math.random) {
  const uswlOf = new Map(); // for mGate gates that share a USWL (same_uswl_as)
  return gates.map((g) => {
    if (g.kind === 'mgate') {
      const r = mgateReading(g, steps, timestamp, g.same_uswl_as ? uswlOf.get(g.same_uswl_as) ?? null : null, rng);
      if (r.uswl != null) uswlOf.set(g.gate_name, r.uswl);
      return r;
    }
    if (isPending(g)) {
      return {
        timestamp, gate_name: g.gate_name, gate_count: g.gate_count ?? null, pending: true,
        uswl: null, delta_h: null, dswl: null, gate_opening1: null, gate_opening2: null, ...NO_FLOW,
      };
    }
    const uswl = randRange(g.min_uswl, g.max_uswl, rng);
    const gate_opening1 = randRange(g.min_gate_opening1, g.max_gate_opening1, rng);
    const { delta_h, dswl, ...flow } = downstreamOf({
      uswl, opening: gate_opening1, sill: null, minUswl: g.min_uswl, minDrop: g.min_delta_h, maxDrop: g.max_delta_h,
    });
    return {
      timestamp,
      gate_name: g.gate_name,
      gate_count: g.gate_count,
      uswl,
      delta_h,
      dswl,
      gate_opening1,
      gate_opening2: g.gate_count >= 2 ? gate_opening1 : null, // all leaves of a gate open equally
      ...flow,
    };
  });
}

// Gate list + meta for one site, from its data (data/*.json, or rows read from the Excel file).
function siteData(site, data, fromXlsx = false) {
  const meta = (pending, steps) => ({
    site: site.id,
    source: data.source ?? null,
    sheet: data.sheet ?? null,
    unit: 'm',
    pending,
    ...(pending && data.note ? { note: data.note } : {}),
    ...(steps ? { steps } : {}),
  });
  if (site.kind === 'mgate') {
    const steps = { ...DEFAULT_STEPS, ...site.steps, ...data.steps };
    const raw = data.gates.map((g) => ({ ...g }));
    for (const [lead, ...others] of site.shared_uswl || []) {
      for (const g of raw) if (others.includes(g.gate_name)) g.same_uswl_as = lead;
    }
    // gates whose Go1 is "not generate" (null) stay without openings
    if (site.min_go1 != null) for (const g of raw) if (g.min_gate_opening1 != null) g.min_gate_opening1 = site.min_go1;
    for (const g of raw) if (site.structures?.[g.gate_name]) g.structure = site.structures[g.gate_name];
    const gates = raw.map((g) => enrichMGate(g, steps));
    const pending = (!fromXlsx && Boolean(data.pending)) || gates.every(isPending);
    return { site, meta: meta(pending, steps), gates, raw, steps };
  }
  const gates = data.gates;
  const pending = fromXlsx ? false : Boolean(data.pending) || gates.every(isPending);
  return { site, meta: meta(pending, null), gates, raw: gates, steps: null };
}

module.exports = { round, thaiTimestamp, seededRng, randRange, isPending, generateReadings, siteData };
