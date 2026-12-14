// POST /api/signup-mail  {id}   sends the Mending Nights guest-list confirmation to one person.
// Called only by the database (ftc_signup, through pg_net) with the header x-ftc-cron, the same secret the Shopify feed
// uses. The database decides who gets one (at most one a day per person, 300 an hour overall); this only writes it.
// The email itself is the automatic email "mending_nights_confirmation", edited in FT Comms under Email > Automatic;
// {{first_name}} and {{answers_link}} are filled in. While ftc_settings 'mending_nights' has a test_inbox, every
// confirmation goes there instead of to the person who signed up, with their address in the subject (for development).
const { rpc, readJson, send } = require('./_lib');
const { sendOne } = require('./_mail');

const THANKS = 'https://foreigntongues.com/pages/mending-nights-thank-you';
const REASON = 'You’re getting this because you joined the Mending Nights guest list on foreigntongues.com.';

module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Not allowed.' });
  const cron = String(req.headers['x-ftc-cron'] || '');
  if (!cron) return send(res, 401, { error: 'Not allowed.' });
  try {
    const { id } = await readJson(req);
    if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) return send(res, 400, { error: 'Who?' });
    const m = await rpc('ftc_signup_mail', { s: cron, pid: id });
    if (!m) return send(res, 200, { ok: true, skipped: true });
    const sender = m.sender || {};
    if (!process.env.RESEND_API_KEY || !sender.from_email) return send(res, 200, { ok: false, note: 'Email isn’t set up in FT Comms Settings.' });
    const email = await rpc('ftc_auto_email', { s: cron, k: 'mending_nights_confirmation' });
    if (!email) return send(res, 200, { ok: false, note: 'The automatic email is missing.' });

    const settings = m.copy || {};
    const testTo = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(settings.test_inbox || '')) ? String(settings.test_inbox) : '';
    const unsub = `https://${req.headers.host}/api/unsub?p=${m.id}&s=${m.unsub}`;
    const sentMail = await sendOne({ ...email, kind: 'auto' }, { first_name: m.first_name, last_name: '' }, testTo || m.email, sender, {
      fields: { answers_link: `${THANKS}?p=${m.id}&t=${m.answer}` }, reason: REASON, unsubscribe: unsub,
      subjectPrefix: testTo ? `[Test for ${m.email}] ` : '',
    }, `mn-confirm-${m.id}-${new Date().toISOString().slice(0, 10)}`);
    await rpc('ftc_signup_logged', { s: cron, pid: m.id, subj: sentMail.subject, body: sentMail.plain.slice(0, 4000), em: testTo || m.email });
    return send(res, 200, { ok: true });
  } catch (e) { return send(res, e.status === 401 ? 401 : 500, { error: e.message || String(e) }); }
};
