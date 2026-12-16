// History: everything anyone has done in FT Comms, newest first. Kept by the database (ftc_history, written by a
// trigger on every ftc_* table): who, when, what, and for a change the old and new value of each field. Nobody can
// edit or delete it, not even an admin. Changes made without a person signed in name what made them (a website
// sign-up, the Shopify sync, FT Events, a scheduled email).
import { sb, person } from './db.js';
import { $, esc } from './ui.js';
import * as M from './model.js';

const WHAT = { ftc_people: 'person', ftc_orgs: 'organization', ftc_segments: 'segment', ftc_emails: 'email', ftc_timeline: 'timeline entry', ftc_settings: 'setting', ftc_event_links: 'event guest-list link' };
const VIA = { ftc_signup: 'Website sign-up', ftc_signup_answers: 'Website sign-up', ftc_shopify_ingest: 'Shopify sync', fte_events: 'FT Events', ftc_sync_event: 'FT Events',
  ftc_due_emails: 'Scheduled email', ftc_cron_sent: 'Scheduled email', ftc_cron_email_done: 'Scheduled email', ftc_backup_done: 'Backup' };
const VERB = { insert: 'Added', update: 'Changed', delete: 'Deleted' };
const SKIP = new Set(['id', 'created_at', 'updated_at', 'created_by', 'last_contact_at']);
const PAGE = 200;

const who = h => {
  const v = h.via && (VIA[h.via] || null);
  if (h.actor) return v && v !== 'Website sign-up' ? `${h.actor} (in ${v})` : h.actor;
  return v || 'Automatic';
};
const field = k => k.replace(/^ext$/, 'imported details').replace(/_/g, ' ');
const show = v => {
  if (v == null || v === '') return '<span class="muted">empty</span>';
  const s = typeof v === 'string' ? v : Array.isArray(v) && v.every(x => typeof x !== 'object') ? v.join(', ') : JSON.stringify(v);
  return esc(s.length > 400 ? s.slice(0, 400) + '…' : s);
};
function details(h) {
  const c = h.changes || {};
  if (h.action === 'update') return Object.entries(c).map(([k, [a, b]]) => `<div class="hi-f"><b>${esc(field(k))}</b><span>${show(a)}</span><span class="hi-arrow">→</span><span>${show(b)}</span></div>`).join('');
  return Object.entries(c).filter(([k, v]) => !SKIP.has(k) && v != null && v !== '' && !(Array.isArray(v) && !v.length)).map(([k, v]) => `<div class="hi-f one"><b>${esc(field(k))}</b><span>${show(v)}</span></div>`).join('');
}
function line(h) {
  const p = h.person_id && person(h.person_id);
  const name = h.label ? `“${esc(h.label)}”` : '';
  const target = p && h.tbl === 'ftc_people' && h.action !== 'delete' ? `<a href="#/p/${p.id}">${name || esc(M.fullName(p))}</a>` : name;
  const whose = p && h.tbl !== 'ftc_people' ? ` for <a href="#/p/${p.id}">${esc(M.fullName(p) || 'someone')}</a>` : '';
  const fields = h.action === 'update' ? ': ' + Object.keys(h.changes || {}).map(field).join(', ') : '';
  return `${VERB[h.action] || h.action} ${WHAT[h.tbl] || h.tbl} ${target}${whose}${esc(fields)}`;
}

const view = { q: '', tbl: '' };
export async function historyPage(main) {
  main.innerHTML = `
    <div class="head"><div><h1>History</h1><p>Everything anyone has done in FT Comms, newest first. Nothing here can be changed or deleted.</p></div></div>
    <div class="toolbar">
      <input class="input" id="hq" type="search" placeholder="Search names, subjects and who did it" value="${esc(view.q)}">
      <select class="input" id="ht"><option value="">Everything</option>${Object.entries(WHAT).map(([k, v]) => `<option value="${k}" ${view.tbl === k ? 'selected' : ''}>${esc(v[0].toUpperCase() + v.slice(1))}s</option>`).join('')}</select>
      <span class="count grow" id="hc"></span>
    </div>
    <div class="panel"><div class="tl" id="hl"><p class="muted small">Loading</p></div><div class="row end" id="hm" hidden><button class="btn small" id="more">Show older</button></div></div>`;
  let rows = [], end = false, token = 0;
  const load = async (more = false) => {
    const mine = ++token;
    let q = sb.from('ftc_history').select('*').order('at', { ascending: false }).order('id', { ascending: false }).limit(PAGE);
    if (view.tbl) q = q.eq('tbl', view.tbl);
    const term = view.q.trim().replace(/[,()%*]/g, ' ').trim();
    if (term) q = q.or(`label.ilike.%${term}%,actor.ilike.%${term}%`);
    if (more && rows.length) q = q.lt('at', rows[rows.length - 1].at);
    const { data, error } = await q; if (mine !== token || !$('#hl', main)) return;
    if (error) { $('#hl', main).innerHTML = `<p class="muted small">Couldn’t load the history: ${esc(error.message)}</p>`; return; }
    rows = more ? rows.concat(data || []) : (data || []); end = (data || []).length < PAGE; draw();
  };
  const draw = () => {
    $('#hc', main).textContent = rows.length ? `${rows.length}${end ? '' : '+'} ${rows.length === 1 ? 'change' : 'changes'}` : '';
    $('#hm', main).hidden = end;
    $('#hl', main).innerHTML = rows.length ? rows.map((h, i) => `<div class="tl-item hi" data-i="${i}">
        <div class="tl-when" title="${esc(new Date(h.at).toLocaleString())}">${esc(M.when(h.at))}</div>
        <div><div class="hi-line"><strong>${esc(who(h))}</strong> ${line(h)}</div><div class="hi-details" hidden>${details(h) || '<span class="muted small">No details.</span>'}</div></div>
        <button class="btn small ghost hi-open">Details</button></div>`).join('')
      : `<p class="muted small">${view.q || view.tbl ? 'Nothing matches.' : 'Nothing has happened yet. Changes show up here from now on.'}</p>`;
  };
  let t = 0;
  $('#hq', main).oninput = e => { view.q = e.target.value; clearTimeout(t); t = setTimeout(() => load(), 300); };
  $('#ht', main).onchange = e => { view.tbl = e.target.value; load(); };
  $('#more', main).onclick = () => load(true);
  main.onclick = e => {
    const b = e.target.closest('.hi-open'); if (!b) return;
    const d = b.closest('.hi').querySelector('.hi-details'); d.hidden = !d.hidden; b.textContent = d.hidden ? 'Details' : 'Hide';
  };
  load();
}
