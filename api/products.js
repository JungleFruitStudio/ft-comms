// GET /api/products   (signed in) the products on foreigntongues.com, for the composer's product block.
// Read from the storefront's public product list (the same products anyone sees on the site), so no Shopify app
// permission is needed. Each: {title, price, image, url}. Kept for 5 minutes.
const { person, send } = require('./_lib');
const SITE = 'https://foreigntongues.com';

let cache = null, at = 0;
module.exports = async (req, res) => {
  const p = await person(req);
  if (!p) return send(res, 401, { error: 'Sign in again.' });
  try {
    if (!cache || Date.now() - at > 5 * 60e3) {
      const r = await fetch(`${SITE}/products.json?limit=250`, { headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error(`The shop didn’t answer (${r.status}).`);
      const j = await r.json();
      cache = (j.products || []).map(x => {
        const prices = (x.variants || []).map(v => Number(v.price)).filter(n => !isNaN(n));
        const lo = prices.length ? Math.min(...prices) : null, hi = prices.length ? Math.max(...prices) : null;
        const fmt = n => '$' + (Number.isInteger(n) ? n : n.toFixed(2));
        return {
          title: x.title, handle: x.handle, url: `${SITE}/products/${x.handle}`,
          price: lo == null ? '' : lo === hi ? fmt(lo) : `From ${fmt(lo)}`,
          image: (x.images && x.images[0] && x.images[0].src) || '',
          available: (x.variants || []).some(v => v.available),
        };
      });
      at = Date.now();
    }
    return send(res, 200, { products: cache });
  } catch (e) { return send(res, 502, { error: e.message || String(e) }); }
};
