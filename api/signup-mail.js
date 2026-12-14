// POST /api/signup-mail  {id}   sends the Mending Nights guest-list confirmation to one person.
// Called only by the database (ftc_signup, through pg_net) with the header x-ftc-cron, the same secret the Shopify feed
// uses. The database decides who gets one (at most one a day per person, 300 an hour overall); this only writes it.
// The words can be changed in ftc_settings under the key 'mending_nights' ({subject, body}); {{first_name}} and
// {{answers_link}} are filled in. While that setting has a test_inbox, every confirmation goes there instead of to the
// person who signed up, with their address in the subject (for development; remove test_inbox at launch).
const { rpc, readJson, send, esc, fill, page } = require('./_lib');

const SUBJECT = 'You’re on the Mending Nights guest list';
const BODY = `Hi {{first_name}},

Thank you for joining the guest list for Mending Nights at the Foreign Tongues Atelier.

Here’s what happens next. A few weeks before each Mending Night, we’ll email you first: the guest list gets 48 hours to book before anyone else, and there are only twelve seats a night.

If you’d like to tell us which weeknight suits you and where in the city you are, it helps us plan: {{answers_link}}

Bring the piece you can’t let go of. We’ll bring the thread, the patches and the prosecco.

See you soon,
Foreign Tongues`;

const THANKS = 'https://foreigntongues.com/pages/mending-nights-thank-you';

module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Not allowed.' });
  const cron = String(req.headers['x-ftc-cron'] || '');
  if (!cron) return send(res, 401, { error: 'Not allowed.' });
  try {
    const { id } = await readJson(req);
    if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) return send(res, 400, { error: 'Who?' });
    const m = await rpc('ftc_signup_mail', { s: cron, pid: id });
    if (!m) return send(res, 200, { ok: true, skipped: true });
    const key = process.env.RESEND_API_KEY, sender = m.sender || {};
    if (!key || !sender.from_email) return send(res, 200, { ok: false, note: 'Email isn’t set up in FT Comms Settings.' });

    const copy = m.copy || {}, who = { first_name: m.first_name, last_name: '' };
    const answers = `${THANKS}?p=${m.id}&t=${m.answer}`;
    const testTo = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(copy.test_inbox || '')) ? String(copy.test_inbox) : '';
    const subject = (testTo ? `[Test for ${m.email}] ` : '') + fill(copy.subject || SUBJECT, who);
    const text = fill(copy.body || BODY, who).replace(/\{\{\s*answers_link\s*\}\}/gi, answers);
    const un = `https://${req.headers.host}/api/unsub?p=${m.id}&s=${m.unsub}`;
    const foot = `${esc(sender.address || '')}<br>You’re getting this because you joined the Mending Nights guest list on foreigntongues.com. <a href="${un}" style="color:#888">Unsubscribe</a>`;

    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', 'Idempotency-Key': `mn-confirm-${m.id}-${new Date().toISOString().slice(0, 10)}` },
      body: JSON.stringify({
        from: `${(sender.from_name || 'Foreign Tongues').replace(/[<>"]/g, '')} <${sender.from_email}>`, to: [testTo || m.email],
        reply_to: sender.reply_to || undefined, subject, html: page(text, who, foot),
        headers: { 'List-Unsubscribe': `<${un}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
      }),
    });
    if (!r.ok) return send(res, 502, { error: 'The email service refused it: ' + (await r.text()).slice(0, 200) });
    await rpc('ftc_signup_logged', { s: cron, pid: m.id, subj: subject, body: text, em: testTo || m.email });
    return send(res, 200, { ok: true });
  } catch (e) { return send(res, e.status === 401 ? 401 : 500, { error: e.message || String(e) }); }
};
