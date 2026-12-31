// POST /api/links   {links: [{path: '/knits/sms2', target: 'https://foreigntongues.com/pages/…?utm_…', own: true}]}
// Called by FT Events (its Share links card) with the person's session: makes sure each short path on foreigntongues.com
// forwards to its target, as a Shopify URL redirect. `own` says the event made this path before, so it may be pointed
// somewhere new; a path that exists and isn't the event's own is left alone and reported as taken. Nothing is deleted.
// Answers {links: [{path, ok, error?}]}, or {error: 'no_permission'} while the Shopify app lacks the scopes
// read_online_store_navigation and write_online_store_navigation.
const { rpc, readJson, send } = require('./_lib');
const { ready, gql, forgetToken } = require('./_shopify');
const ORIGINS = ['https://ft-events.vercel.app', 'https://ft-events-jungle-fruit.vercel.app', 'https://ft-events-git-main-jungle-fruit.vercel.app'];
const PATH = /^\/[a-z0-9]+(-[a-z0-9]+)*\/[a-z0-9]+(-[a-z0-9]+)*$/;

const FIND = `query($q: String!) { urlRedirects(first: 20, query: $q) { nodes { id path target } } }`;
const CREATE = `mutation($r: UrlRedirectInput!) { x: urlRedirectCreate(urlRedirect: $r) { urlRedirect { id } userErrors { message } } }`;
const UPDATE = `mutation($id: ID!, $r: UrlRedirectInput!) { x: urlRedirectUpdate(id: $id, urlRedirect: $r) { urlRedirect { id } userErrors { message } } }`;
const denied = e => /access denied|required access/i.test(e.message || '');

// a link to our own site is kept without the domain, as Shopify's own redirects are
function clean(target) {
  const u = new URL(target); if (u.protocol !== 'https:') throw new Error('The page has to start with https://');
  return /^(www\.)?foreigntongues\.com$/i.test(u.hostname) ? u.pathname + u.search + u.hash : u.href;
}
async function one({ path, target, own }) {
  if (!PATH.test(path || '')) return { path, ok: false, error: 'That short link isn’t valid.' };
  try { target = clean(target); } catch (e) { return { path, ok: false, error: 'The page the links open isn’t a full web address.' }; }
  const r = (await gql(FIND, { q: `path:'${path}'` })).urlRedirects.nodes.find(x => x.path.toLowerCase() === path);
  if (r && r.target === target) return { path, ok: true };
  if (r && !own) return { path, ok: false, error: 'taken' };
  const errs = (await gql(r ? UPDATE : CREATE, { ...(r ? { id: r.id } : {}), r: { path, target } })).x.userErrors;
  return errs && errs.length ? { path, ok: false, error: errs[0].message } : { path, ok: true };
}

module.exports = async (req, res) => {
  const from = String(req.headers.origin || '');
  if (ORIGINS.includes(from)) { res.setHeader('Access-Control-Allow-Origin', from); res.setHeader('Vary', 'Origin'); res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type'); res.setHeader('Access-Control-Allow-Methods', 'POST'); res.setHeader('Access-Control-Max-Age', '86400'); }
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  if (req.method !== 'POST') return send(res, 405, { error: 'Not allowed.' });
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''); let ok = false;
  try { const p = token && await rpc('fts_join', {}, token); ok = !!(p && p.user_id) && (await rpc('fte_allowed', {}, token)) === true; } catch (e) {}
  if (!ok) return send(res, 401, { error: 'Sign in again.' });
  if (!ready) return send(res, 200, { error: 'no_permission' });
  const links = ((await readJson(req)).links || []).slice(0, 30), run = async () => { const out = []; for (const l of links) out.push(await one(l || {})); return out; };
  try {
    let out; try { out = await run(); } catch (e) { if (!denied(e)) throw e; forgetToken(); out = await run(); }
    return send(res, 200, { links: out });
  } catch (e) { return denied(e) ? send(res, 200, { error: 'no_permission' }) : send(res, 502, { error: e.message || String(e) }); }
};
