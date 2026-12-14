// POST /api/send-due   sends the scheduled emails whose time has come.
// Called every 5 minutes by the database's timer (header x-ftc-cron), and only when something is due. The database
// hands over each due email with its people and marks it as sending (ftc_due_emails), so two runs never send one twice.
// The same rules as sending by hand: marketing only to people who agreed and haven't unsubscribed (and only if an admin
// scheduled it), nobody gets it twice, everyone reached gets it on their timeline.
const { rpc, send } = require('./_lib');
const { sendMany, REASON } = require('./_mail');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Not allowed.' });
  const cron = String(req.headers['x-ftc-cron'] || '');
  if (!cron) return send(res, 401, { error: 'Not allowed.' });
  let due;
  try { due = await rpc('ftc_due_emails', { s: cron }); } catch (e) { return send(res, 401, { error: 'Not allowed.' }); }
  const sender = due.sender || {}, origin = 'https://' + req.headers.host, done = [];
  for (const d of due.due || []) {
    const email = d.email, marketing = email.kind === 'marketing';
    let sent = 0, skipped = 0, error = '';
    try {
      if (!process.env.RESEND_API_KEY || !sender.from_email) throw new Error('Email isn’t set up in Settings.');
      if (marketing && !sender.address) throw new Error('Add your postal address in Settings first.');
      const had = new Set(d.had || []);
      const to = (d.people || []).filter(q => (q.emails || []).length && !had.has(q.id) && (!marketing || (q.email_ok && !q.unsubscribed_at)));
      skipped = (email.to_ids || []).length - to.length - had.size;
      const sigs = Object.fromEntries((d.people || []).map(q => [q.id, q.unsub]));
      const r = await sendMany(email, to, sender, { origin, sigs, reasonMarketing: REASON, byUser: d.by, idemBase: `${email.id}-sched-${had.size}`,
        log: rows => rpc('ftc_cron_sent', { s: cron, rows }) });
      sent = r.sent + had.size;
    } catch (e) { error = e.message || String(e); }
    await rpc('ftc_cron_email_done', { s: cron, eid: email.id, ok: !error, st: { sent, skipped, scheduled: true, ...(error ? { error } : {}) } });
    done.push({ id: email.id, sent, error });
  }
  return send(res, 200, { ok: true, done });
};
