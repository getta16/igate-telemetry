// The JSON API, shared by the local server (server.js) and the Cloudflare Worker (worker/index.js).
//
// Values change every 5 minutes, exactly on the clock (00, 05, 10, ... minutes). Each 5-minute
// slot's values come from a random generator seeded with the site and the slot number, so they
// can be recomputed at any time: no scheduler, no stored state, and the history of the last
// 100 slots is recomputed the same way.
'use strict';

const { thaiTimestamp, seededRng, generateReadings, isPending } = require('./generate');
const { cachedDataset } = require('./mgate');

const INTERVAL_SEC = 5 * 60;
const HISTORY_LIMIT = 100;
const slotOf = (ms) => Math.floor(ms / (INTERVAL_SEC * 1000));
const slotTime = (slot) => new Date(slot * INTERVAL_SEC * 1000);

// sites: array of siteData() results (lib/generate.js)
function createApi(sites) {
  const cache = new Map(); // `${site}:${slot}` -> readings (bounded)

  function readingsAt(sd, slot) {
    const key = `${sd.site.id}:${slot}`;
    let r = cache.get(key);
    if (!r) {
      r = generateReadings(sd.gates, thaiTimestamp(slotTime(slot)), sd.steps || undefined, seededRng(key));
      cache.set(key, r);
      if (cache.size > 2 * HISTORY_LIMIT * sites.length + 10) cache.delete(cache.keys().next().value);
    }
    return r;
  }

  const findGate = (list, name) => {
    const key = decodeURIComponent(name).toLowerCase();
    return list.find((g) => g.gate_name.toLowerCase() === key);
  };
  const ok = (body) => ({ status: 200, body });
  const notFound = (msg = 'ไม่พบ endpoint นี้') => ({ status: 404, body: { error: msg } });

  function handleSite(sd, rest, now) {
    const [resource, name, sub] = rest;
    const { site, meta, gates, raw, steps } = sd;
    const slot = slotOf(now);

    if (resource === 'gates' && rest.length <= 2) {
      if (!name) return ok({ ...meta, count: gates.length, gates });
      const g = findGate(gates, name);
      return g ? ok({ ...g, pending: isPending(g) }) : notFound(`ไม่พบประตู ${name}`);
    }

    if (resource === 'telemetry') {
      const latest = readingsAt(sd, slot);
      const timing = { interval_sec: INTERVAL_SEC, next_update: thaiTimestamp(slotTime(slot + 1)) };
      if (!name) return ok({ site: site.id, ...timing, unit: 'm', pending: meta.pending, telemetry: latest });
      const g = findGate(latest, name);
      if (!g) return notFound(`ไม่พบประตู ${name}`);
      if (sub === 'history') {
        const history = [];
        for (let s = slot - HISTORY_LIMIT + 1; s <= slot; s++) {
          const r = readingsAt(sd, s).find((x) => x.gate_name === g.gate_name);
          if (r && !r.pending && r.generated !== false) history.push(r);
        }
        return ok({ gate_name: g.gate_name, ...timing, history });
      }
      if (sub) return notFound();
      return ok(g);
    }

    if (resource === 'dataset' && site.kind === 'mgate' && rest.length <= 2) {
      const pick = name ? raw.filter((g) => g.gate_name.toLowerCase() === decodeURIComponent(name).toLowerCase()) : raw;
      if (name && !pick.length) return notFound(`ไม่พบประตู ${name}`);
      const rows = pick.flatMap((g) => (g.pending ? [] : cachedDataset(g, steps)));
      return name
        ? ok({ gate_name: pick[0].gate_name, steps, count: rows.length, rows })
        : ok({ site: site.id, pending: meta.pending, steps, count: rows.length, rows });
    }

    return notFound();
  }

  // pathname: e.g. /api/mgate/telemetry/mGate1.json (".json" is optional). Returns {status, body}.
  function handle(pathname, now = Date.now()) {
    const parts = pathname.split('/').filter(Boolean);
    if (!parts.length) return notFound();
    parts[parts.length - 1] = parts[parts.length - 1].replace(/\.json$/i, '');
    // longest API prefix first, so api/mgate/... is not taken as api/<resource>
    const ordered = [...sites].sort((a, b) => b.site.api.length - a.site.api.length);
    for (const sd of ordered) {
      const prefix = sd.site.api.split('/');
      if (prefix.every((p, i) => parts[i] === p)) return handleSite(sd, parts.slice(prefix.length), now);
    }
    return notFound();
  }

  return { handle };
}

module.exports = { createApi, INTERVAL_SEC, HISTORY_LIMIT };
