// POST /api/signup   the Mending Nights guest-list form on foreigntongues.com when the browser runs no JavaScript.
// (With JavaScript the page calls the database's ftc_signup directly and never comes here.)
// Takes the form as posted, adds the person through ftc_signup, and sends the visitor on to the thank-you page.
// form fields: email, first_name, theme (repeated), utm_source, utm_medium, utm_campaign, website (a trap for bots)
const { rpc } = require('./_lib');

const SITE = 'https://foreigntongues.com';
const PAGE = SITE + '/pages/mending-nights';
const THANKS = SITE + '/pages/mending-nights-thank-you';

async function form(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {   // Vercel already read the form
    const f = new URLSearchParams();
    for (const [k, v] of Object.entries(req.body)) for (const x of [].concat(v)) f.append(k, String(x));
    return f;
  }
  const chunks = []; for await (const c of req) chunks.push(c);
  const raw = typeof req.body === 'string' ? req.body : Buffer.concat(chunks).toString('utf8');
  return new URLSearchParams(raw);
}
const go = (res, url) => { res.statusCode = 303; res.setHeader('Location', url); res.setHeader('Cache-Control', 'no-store'); res.end(); };

module.exports = async (req, res) => {
  if (req.method !== 'POST') return go(res, PAGE);
  let f; try { f = await form(req); } catch (e) { return go(res, PAGE + '?signup=error#guest-list'); }
  if ((f.get('website') || '').trim()) return go(res, THANKS);   // a bot filled the hidden field
  const src = {}; for (const k of ['source', 'medium', 'campaign']) { const v = (f.get('utm_' + k) || '').trim(); if (v) src[k] = v; }
  src.page = 'mending-nights';
  try {
    const r = await rpc('ftc_signup', { em: f.get('email') || '', first: f.get('first_name') || '', themes: f.getAll('theme'), src });
    return go(res, `${THANKS}?p=${r.id}&t=${r.t}`);
  } catch (e) {
    return go(res, PAGE + '?signup=' + (/bad_email/.test(e.message) ? 'email' : 'error') + '#guest-list');
  }
};
