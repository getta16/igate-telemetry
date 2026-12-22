// Cloudflare Worker: serves the page (from ./public via static assets) and the JSON API.
// Values change every 5 minutes on the clock and are recomputed on each request (lib/api.js),
// so nothing needs to run on a schedule. Gate ranges come from data/*.json (bundled at deploy).
import gatesData from '../data/gates.json';
import mgatesData from '../data/mgates.json';
import sitesModule from '../lib/sites.js';
import generateModule from '../lib/generate.js';
import apiModule from '../lib/api.js';

const { SITES } = sitesModule;
const DATA = { igate: gatesData, mgate: mgatesData };
const api = apiModule.createApi(SITES.map((site) => generateModule.siteData(site, DATA[site.id])));

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.split('/')[1] === 'api') {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return Response.json({ error: 'method not allowed' }, { status: 405, headers: CORS });
      }
      const { status, body } = api.handle(url.pathname);
      return new Response(JSON.stringify(body, null, 2), {
        status,
        headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }
    // every site page (index.html, mgate.html, ...) is the same file
    if (SITES.some((s) => url.pathname === '/' + s.page)) {
      return env.ASSETS.fetch(new Request(new URL('/', url), request));
    }
    return env.ASSETS.fetch(request);
  },
};
