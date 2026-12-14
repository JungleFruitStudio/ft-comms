// Shared by every send (api/send.js, api/send-due.js, api/signup-mail.js): builds each person's email from the email's
// blocks with the one layout in js/render.mjs, and hands it to Resend.
const { esc } = require('./_lib');

let R = null;
const render = async () => R || (R = await import('../js/render.mjs'));

async function resend(path, body, idem) {
  const r = await fetch('https://api.resend.com' + path, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json', ...(idem ? { 'Idempotency-Key': idem } : {}) },
    body: JSON.stringify(body),
  });
  const txt = await r.text(); let j = {}; try { j = JSON.parse(txt); } catch (e) {}
  if (!r.ok) throw new Error('The email service refused it: ' + (j.message || txt.slice(0, 200) || r.status));
  return j;
}
const chunks = (a, n) => { const out = []; for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n)); return out; };
const fromOf = sender => `${(sender.from_name || 'Foreign Tongues').replace(/[<>"]/g, '')} <${sender.from_email}>`;

// one person's email: {subject, html, text, headers}
async function build(email, person, sender, opts = {}) {
  const { renderEmail, renderText, blocksOf, fieldsFor, fill } = await render();
  const fields = fieldsFor(person, opts.fields || {});
  const blocks = blocksOf(email);
  const unsub = opts.unsubscribe || '';
  const foot = email.kind === 'direct' ? {} : { reason: opts.reason || '', address: sender.address || '', unsubscribe: unsub };
  const subject = (opts.subjectPrefix || '') + fill(email.subject || '', fields);
  return {
    subject,
    html: renderEmail({ subject, preheader: email.preheader, blocks }, fields, foot),
    text: renderText({ blocks }, fields, foot),
    headers: unsub ? { 'List-Unsubscribe': `<${unsub}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } : undefined,
    plain: renderText({ blocks }, fields, {}),
  };
}

// one email to one address (tests, automatic emails)
async function sendOne(email, person, to, sender, opts = {}, idem) {
  const m = await build(email, person, sender, opts);
  await resend('/emails', { from: fromOf(sender), to: [to], reply_to: sender.reply_to || undefined, subject: m.subject, html: m.html, text: m.text, ...(m.headers ? { headers: m.headers } : {}) }, idem);
  return m;
}

// a whole send to many people, 100 at a time. log(rows) is called after each batch with the timeline rows to keep.
async function sendMany(email, people, sender, { origin, sigs, reasonMarketing, byUser, log, idemBase }) {
  let sent = 0; const ids = [];
  const parts = chunks(people, 100);
  for (let n = 0; n < parts.length; n++) {
    const built = [];
    for (const q of parts[n]) {
      const unsub = email.kind === 'marketing' && sigs[q.id] ? `${origin}/api/unsub?p=${q.id}&s=${sigs[q.id]}` : '';
      const m = await build(email, q, sender, { unsubscribe: unsub, reason: email.kind === 'marketing' ? reasonMarketing : '' });
      built.push({ q, m });
    }
    await resend('/emails/batch', built.map(({ q, m }) => ({ from: fromOf(sender), to: [q.emails[0]], reply_to: sender.reply_to || undefined, subject: m.subject, html: m.html, text: m.text, ...(m.headers ? { headers: m.headers } : {}) })), `${idemBase}-${n}`);
    await log(built.map(({ q, m }) => ({ person_id: q.id, kind: 'email_out', summary: m.subject, body: m.plain.slice(0, 4000), meta: { email_id: email.id, to: q.emails[0], marketing: email.kind === 'marketing' }, by_user: byUser || null })));
    sent += parts[n].length; ids.push(...parts[n].map(q => q.id));
  }
  return { sent, ids };
}

const REASON = 'You’re getting this because you agreed to hear from Foreign Tongues.';
module.exports = { build, sendOne, sendMany, resend, esc, REASON };
