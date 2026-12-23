// Steady flow under a sluice gate: the downstream level that goes with an upstream level and a
// gate opening. Pure functions (bundled into the Cloudflare Worker). Depths are above the sill,
// in metres; discharge q is per metre of gate width (m3/s per m).
//
// The gate and the canal below it must carry the same q:
// - Gate: free jet (energy equation), or submerged jet when the tail water is deeper than the
//   conjugate depth of the jet (energy + momentum). With the leaf clear of the water, or nearly
//   so, the opening acts as a broad-crested weir (Villemonte submergence).
// - Canal: a level reach ending in a pool. Friction makes the water at the gate stand higher
//   than the pool: h^(13/3) = pool^(13/3) + 13/3 n^2 q^2 L (gradually varied flow, Manning).
// The pool level comes from the sheet: USWL - Max_Delta_H, the level when almost no water passes.
// Canal roughness and length are not in the data; the values below are assumptions.
'use strict';

const G = 9.81;
const CC = 0.61;           // contraction of the jet under a sharp-edged leaf
const CANAL_N = 0.03;      // assumed Manning n (earth canal)
const CANAL_L = 5000;      // assumed distance to the downstream pool (m)
const ASSUMED_POOL = 1.6;  // assumed lowest pool depth over the sill when Sill_Elev is unknown (m)

const M = 13 / 3;
const CANAL_K = M * CANAL_N ** 2 * CANAL_L;

const canalDepth = (q, pool) => (pool ** M + CANAL_K * q * q) ** (1 / M);
const canalFlow = (h, pool) => Math.sqrt(Math.max(0, h ** M - pool ** M) / CANAL_K);

function weirFlow(H, h2) {
  return 1.705 * H ** 1.5 * Math.max(0, 1 - Math.min(1, h2 / H) ** 1.5) ** 0.385;
}

const freeJetFlow = (H, y1) => y1 * Math.sqrt((2 * G * H) / (1 + y1 / H));

// Depth after a hydraulic jump from a jet of depth y1
const conjugateDepth = (q, y1) => (y1 / 2) * (Math.sqrt(1 + (8 * q * q) / (G * y1 ** 3)) - 1);

function orificeFlow(H, h2, a) {
  const y1 = CC * a;
  const free = freeJetFlow(H, y1);
  if (h2 <= conjugateDepth(free, y1)) return free;
  // energy: y = H - Q K;  momentum: y^2 = h2^2 - 4 Q D;  Q = q^2 / 2g, y = depth over the jet
  const K = 1 / y1 ** 2 - 1 / H ** 2;
  const b = H * K - 2 * (1 / y1 - 1 / h2);
  const disc = b * b - K * K * (H * H - h2 * h2);
  if (disc < 0) return free;
  return Math.min(free, Math.sqrt(2 * G * Math.max(0, (b - Math.sqrt(disc)) / (K * K))));
}

const gateFlow = (H, h2, a) => (a >= H ? weirFlow(H, h2) : Math.min(orificeFlow(H, h2, a), weirFlow(H, h2)));

// H: upstream depth, a: opening, minDrop / maxDrop: the sheet's Min / Max_Delta_H.
// Returns { drop, q, state, gateDepth }; gateDepth = water depth just behind the leaf.
// state: 'free' (jet, then hydraulic jump) | 'submerged' | 'open' (leaf clear of the water)
function gateHydraulics(H, a, minDrop, maxDrop) {
  const pool = Math.max(0.05, H - maxDrop);
  let lo = pool, hi = H;
  for (let i = 0; i < 50; i++) { // more tail water -> less flow -> lower canal, so there is one balance
    const mid = (lo + hi) / 2;
    if (canalDepth(gateFlow(H, mid, a), pool) > mid) lo = mid; else hi = mid;
  }
  const h2 = Math.max(pool, Math.min(H - minDrop, lo));
  const q = canalFlow(h2, pool);
  if (a >= H) return { drop: H - h2, q, state: 'open', gateDepth: h2 };
  const y1 = CC * a;
  if (h2 <= conjugateDepth(freeJetFlow(H, y1), y1)) return { drop: H - h2, q, state: 'free', gateDepth: y1 };
  const y = Math.sqrt(Math.max(y1 * y1, h2 * h2 - ((2 * q * q) / G) * (1 / y1 - 1 / h2)));
  return { drop: H - h2, q, state: 'submerged', gateDepth: Math.min(h2, y) };
}

const r2 = (v) => Math.round(v * 100) / 100;

// The same with elevations, as telemetry fields. sill null: assumed below the lowest pool level.
function downstreamOf({ uswl, opening, sill, minUswl, minDrop, maxDrop }) {
  const s = sill ?? minUswl - maxDrop - ASSUMED_POOL;
  const f = gateHydraulics(uswl - s, opening, minDrop, maxDrop);
  const delta_h = r2(f.drop);
  const dswl = r2(uswl - delta_h);
  return {
    delta_h,
    dswl,
    flow_state: f.state,
    level_at_gate: f.state === 'open' ? dswl : Math.min(dswl, r2(s + f.gateDepth)),
    flow_per_m: r2(f.q),
  };
}

const NO_FLOW = { flow_state: null, level_at_gate: null, flow_per_m: null };

module.exports = { gateHydraulics, gateFlow, orificeFlow, freeJetFlow, conjugateDepth, canalDepth, downstreamOf, NO_FLOW, CC };
