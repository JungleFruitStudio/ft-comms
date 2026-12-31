// Signing in to Shopify and asking it things, for the endpoints that need it (api/shopify.js, api/links.js).
// (the variables are shared across the FT projects in Vercel, where they carry an FT_ prefix; the plain names work too)
const env = n => process.env['FT_SHOPIFY_' + n] || process.env['SHOPIFY_FT_' + n] || process.env['SHOPIFY_' + n] || '';
const SHOP = (env('SHOP') || 'foreigntongues.myshopify.com').replace(/^https?:\/\//, '').replace(/\/.*$/, ''), API = '2026-10';
const ID = env('CLIENT_ID'), SECRET = env('CLIENT_SECRET');

let token = '', tokenExp = 0;
const forgetToken = () => { token = ''; };   // (after the app is given a new permission, an older token doesn't have it)
async function shopifyToken() {
  if (token && Date.now() < tokenExp - 60e3) return token;
  const r = await fetch(`https://${SHOP}/admin/oauth/access_token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'client_credentials', client_id: ID, client_secret: SECRET }) });
  if (!r.ok) throw new Error(`Shopify didn’t accept the app’s sign-in (${r.status}). Check the client id and secret, and that the app is installed on ${SHOP}.`);
  const j = await r.json(); token = j.access_token; tokenExp = Date.now() + (Number(j.expires_in) || 3600) * 1000; return token;
}
async function gql(query, variables) {
  const r = await fetch(`https://${SHOP}/admin/api/${API}/graphql.json`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': await shopifyToken() }, body: JSON.stringify({ query, variables }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || (j.errors && j.errors.length)) throw new Error('Shopify: ' + ((j.errors && j.errors[0] && j.errors[0].message) || r.status));
  return j.data;
}

module.exports = { SHOP, ready: !!(ID && SECRET), gql, forgetToken };
