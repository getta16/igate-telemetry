// mGate rules, ported from the mGate Apps Script (generateGateDataset):
//
// Source sheet layout: row 1 title, row 2 headers, data from row 3, columns A–K:
//   A Gate | B Min_USWL | C Max_USWL | D Min_Delta_H | E Max_Delta_H | F DSWL (unused)
//   G Min_Go1 | H Max_Go1 | I Go2 rule | J Go3 rule | K Sill_Elev
//
// - "not generate" (or blank) in USWL skips the gate entirely.
// - "not generate" in Go1: only USWL is generated (no gate openings), e.g. mGate2.
// - "not generate" (or blank) in Delta_H: no head-difference rule; DSWL = USWL - STEP_DSWL,
//   or no DSWL at all when column F also says "not generate" (mGate1/2 in the mGate sheet).
// - Max_Delta_H may be a number or the expression "USWL-Sill_Elev-0.5".
// - Go2 rule: "same as Go1", a number, or "no second gate".
//   Go3 rule: "same as Go2", "same as Go1", a number, or "no third gate".
// - Gates linked by same_uswl_as (lib/sites.js shared_uswl, "mGate 1 and 2 use the same USWL")
//   get the same USWL in every telemetry snapshot.
// - Flow_Regime: DSWL > Sill_Elev -> Submerged_Check, else Free_Or_Sill (No_Delta_Rule without ΔH).
//
// - Not in the Apps Script: it combines every Delta_H with every opening. Here Delta_H and DSWL
//   follow from USWL and Go1 (lib/hydraulics.js), within the sheet's Min / Max_Delta_H.
//
// The dataset has one row per USWL and Go1 at fixed steps. Telemetry here picks
// one random row of that dataset per gate, so every published value is a valid dataset row.
'use strict';

const { downstreamOf, NO_FLOW } = require('./hydraulics');

const DEFAULT_STEPS = { uswl: 0.5, dswl: 0.5, go1: 0.5 };
const FIRST_DATA_ROW = 3;
const EPS = 1e-7;

const round2 = (v) => Math.round(v * 100) / 100;
const text = (v) => String(v ?? '').trim().toLowerCase();
const isSkip = (v) => ['', 'not generate', 'no second gate', 'no third gate'].includes(text(v));
const num = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
const raw = (v) => (v == null ? null : typeof v === 'number' ? v : String(v).trim());

// Values from min to max (inclusive) at a fixed step, without float drift.
function steps(min, max, step) {
  const out = [];
  if (min == null || max == null || !(step > 0)) return out;
  for (let i = 0; min + i * step <= max + EPS; i++) out.push(min + i * step);
  return out;
}

// ---------- reading the sheet ----------

// Data rows run from row 3 to the first blank row (notes below the table are ignored).
function parseMGateRows(rows) {
  const gates = [];
  for (const r of rows.slice(FIRST_DATA_ROW - 1)) {
    const name = String((r && r[0]) ?? '').trim();
    if (!name) break;
    gates.push({
      gate_name: name,
      generate: !isSkip(r[1]),
      min_uswl: num(r[1]),
      max_uswl: num(r[2]),
      min_gate_opening1: num(r[6]),
      max_gate_opening1: num(r[7]),
      sill_elev: num(r[10]),
      remark: raw(r[11]),
      rules: {
        min_delta_h: raw(r[3]),
        max_delta_h: raw(r[4]),
        dswl: raw(r[5]),
        gate_opening2: raw(r[8]),
        gate_opening3: raw(r[9]),
      },
    });
  }
  return gates;
}

// ---------- the dataset (USWL and Go1 loops of the Apps Script) ----------

function evaluateMaxDelta(expr, uswl, sillElev) {
  const cleaned = String(expr ?? '').toUpperCase().replace(/\s+/g, '');
  if (cleaned === 'USWL-SILL_ELEV-0.5') return uswl - sillElev - 0.5;
  const n = Number(expr);
  return Number.isFinite(n) ? n : -1;
}

function resolveGate(rule, go1, go2) {
  const t = text(rule);
  if (t === 'same as go1') return go1;
  if (t === 'same as go2') return go2;
  return num(rule); // a fixed number, or null for "no second/third gate"
}

function resolveSecondaryGates(go1, rules) {
  const g1 = go1 == null ? null : round2(go1);
  const go2 = resolveGate(rules.gate_opening2, g1, null);
  const go3 = resolveGate(rules.gate_opening3, g1, go2);
  return [go2, go3];
}

function mgateDataset(g, stepCfg = DEFAULT_STEPS) {
  const out = [];
  if (!g.generate || g.min_uswl == null || g.max_uswl == null) return out;
  const st = { ...DEFAULT_STEPS, ...stepCfg };
  const sill = g.sill_elev ?? 0;
  const rules = g.rules || {};
  const skipDelta = isSkip(rules.min_delta_h) || isSkip(rules.max_delta_h);
  const noDswl = text(rules.dswl) === 'not generate';
  // Go1 "not generate": one row per USWL with no openings
  const go1s = g.min_gate_opening1 == null ? [null] : steps(g.min_gate_opening1, g.max_gate_opening1, st.go1);

  const push = (uswl, deltaH, dswl, go1, regime, flow = NO_FLOW) => {
    const [go2, go3] = resolveSecondaryGates(go1, rules);
    out.push({
      gate_name: g.gate_name,
      uswl: round2(uswl),
      delta_h: deltaH == null ? null : round2(deltaH),
      dswl: dswl == null ? null : round2(dswl),
      gate_opening1: go1 == null ? null : round2(go1),
      gate_opening2: go2,
      gate_opening3: go3,
      sill_elev: g.sill_elev ?? null,
      flow_regime: regime,
      flow_state: flow.flow_state,
      level_at_gate: flow.level_at_gate,
      flow_per_m: flow.flow_per_m,
    });
  };

  for (const uswl of steps(g.min_uswl, g.max_uswl, st.uswl)) {
    if (skipDelta) {
      for (const go1 of go1s) push(uswl, null, noDswl ? null : uswl - st.dswl, go1, 'No_Delta_Rule');
      continue;
    }
    const minDelta = Number(rules.min_delta_h);
    const effMaxDelta = evaluateMaxDelta(rules.max_delta_h, uswl, sill);
    if (!(effMaxDelta >= minDelta)) continue;
    for (const go1 of go1s) {
      if (go1 == null) { push(uswl, null, null, null, 'No_Delta_Rule'); continue; } // no opening, no flow to compute
      const f = downstreamOf({ uswl, opening: go1, sill: g.sill_elev, minUswl: g.min_uswl, minDrop: minDelta, maxDrop: effMaxDelta });
      push(uswl, f.delta_h, f.dswl, go1, f.dswl > sill ? 'Submerged_Check' : 'Free_Or_Sill', f);
    }
  }
  return out;
}

// ---------- gate summary for the page / API ----------

function minMax(rows, key) {
  const vals = rows.map((r) => r[key]).filter((v) => typeof v === 'number');
  return vals.length ? [Math.min(...vals), Math.max(...vals)] : [null, null];
}

const datasetCache = new WeakMap();
function cachedDataset(g, stepCfg) {
  const key = JSON.stringify(stepCfg);
  const hit = datasetCache.get(g);
  if (hit && hit.key === key) return hit.rows;
  const rows = mgateDataset(g, stepCfg);
  datasetCache.set(g, { key, rows });
  return rows;
}

// Adds the ranges the page uses (taken from the dataset) to a gate read from the sheet.
function enrichMGate(g, stepCfg) {
  if (g.pending) return { kind: 'mgate', ...g, pending: true };
  const rows = cachedDataset(g, stepCfg);
  const [minD, maxD] = minMax(rows, 'delta_h');
  const [minDs, maxDs] = minMax(rows, 'dswl');
  const [min2, max2] = minMax(rows, 'gate_opening2');
  const [min3, max3] = minMax(rows, 'gate_opening3');
  const [go2, go3] = resolveSecondaryGates(1, g.rules || {});
  const out = {
    kind: 'mgate',
    gate_name: g.gate_name,
    generate: g.generate,
    gate_count: g.min_gate_opening1 == null ? 0 : 1 + (go2 != null ? 1 : 0) + (go3 != null ? 1 : 0),
    structure: g.structure || 'gate',
    ...(g.same_uswl_as ? { same_uswl_as: g.same_uswl_as } : {}),
    min_uswl: g.min_uswl,
    max_uswl: g.max_uswl,
    min_delta_h: minD,
    max_delta_h: maxD,
    min_dswl: minDs,
    max_dswl: maxDs,
    min_gate_opening1: g.min_gate_opening1,
    max_gate_opening1: g.max_gate_opening1,
    min_gate_opening2: min2,
    max_gate_opening2: max2,
    min_gate_opening3: min3,
    max_gate_opening3: max3,
    sill_elev: g.sill_elev ?? null,
    ...(g.remark ? { remark: g.remark } : {}),
    rules: g.rules,
    dataset_rows: rows.length,
  };
  datasetCache.set(out, { key: JSON.stringify(stepCfg), rows }); // readings use the enriched gate
  return out;
}

// sharedUswl: USWL already picked for the gate named in g.same_uswl_as (if any).
function mgateReading(g, stepCfg, timestamp, sharedUswl = null, rng = Math.random) {
  const base = { timestamp, gate_name: g.gate_name, gate_count: g.gate_count ?? null };
  const empty = { uswl: null, delta_h: null, dswl: null, gate_opening1: null, gate_opening2: null, gate_opening3: null, sill_elev: g.sill_elev ?? null, flow_regime: null, ...NO_FLOW };
  if (g.pending) return { ...base, pending: true, ...empty };
  let rows = cachedDataset(g, stepCfg);
  if (sharedUswl != null) {
    const same = rows.filter((r) => Math.abs(r.uswl - sharedUswl) < EPS);
    if (same.length) rows = same;
  }
  if (!rows.length) return { ...base, generated: false, ...empty };
  const { gate_name, ...row } = rows[Math.floor(rng() * rows.length)];
  return { ...base, generated: true, ...row };
}

module.exports = { parseMGateRows, mgateDataset, cachedDataset, enrichMGate, mgateReading, DEFAULT_STEPS };
