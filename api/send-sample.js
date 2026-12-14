// POST /api/send-sample  {auto_key, to, first_name?}   sends one sample of an automatic email to an address, to show
// someone how it looks. Nobody is added to FT Comms and no guest list changes. Only the database can call it (header
// x-ftc-cron), so samples are sent on purpose, by whoever runs FT Comms' database.
const { rpc, readJson, send } = require('./_lib');
const { sendOne } = require('./_mail');

const SAMPLE = { mending_nights_confirmation: { fields: { answers_link: 'https://foreigntongues.com/pages/mending-nights-thank-you' }, reason: 'You’re getting this because you joined the Mending Nights guest list on foreigntongues.com.' } };

module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Not allowed.' });
  const cron = String(req.headers['x-ftc-cron'] || '');
  let ok = false; try { ok = !!cron && (await rpc('ftc_cron_ok', { s: cron })) === true; } catch (e) {}
  if (!ok) return send(res, 401, { error: 'Not allowed.' });
  try {
    const { auto_key, to, first_name } = await readJson(req);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(to || ''))) return send(res, 400, { error: 'Which address?' });
    const email = await rpc('ftc_auto_email', { s: cron, k: String(auto_key || '') });
    if (!email) return send(res, 404, { error: 'No such automatic email.' });
    const sender = (await rpc('ftc_sender', { s: cron })) || {};
    if (!process.env.RESEND_API_KEY || !sender.from_email) return send(res, 400, { error: 'Email isn’t set up in Settings.' });
    const s = SAMPLE[email.auto_key] || {};
    const m = await sendOne({ ...email, kind: 'auto' }, { first_name: first_name || '', last_name: '' }, String(to), sender, { fields: s.fields || {}, reason: s.reason || '' });
    return send(res, 200, { ok: true, to, subject: m.subject });
  } catch (e) { return send(res, 500, { error: e.message || String(e) }); }
};
