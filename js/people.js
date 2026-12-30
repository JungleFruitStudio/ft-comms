// People: the list (search, filter by tag or saved segment, pick people to email or tag) and one person's page
// (their details, how to reach them, what they agreed to, and everything that has happened with them).
import { state, person, org, segment, create, update, remove, timeline, addEntry, updateEntry, removeEntry, listPerson, entry } from './db.js';
import { setLive, liveForm, okToReplace, isTyping } from './live.js';
import { richEditor, entryBody, asHtml } from './rich.js';
import { $, $$, esc, toast, modal, confirmBox, promptBox } from './ui.js';
import * as M from './model.js';
import { refreshCount } from './home.js';

const orgOf = id => org(id);
// what the list was last filtered by (kept on this computer)
let view = { q: '', tag: '', seg: '', sort: 'name', dir: 1 };
try { Object.assign(view, JSON.parse(localStorage.getItem('ftc.view') || '{}')); } catch (e) {}
const remember = () => { try { localStorage.setItem('ftc.view', JSON.stringify(view)); } catch (e) {} };
const picked = new Set();

/* a box of tags: chips with ×, type and press Enter (or pick a suggestion) to add. On people the automatic tags can't be
   added or removed by hand; pickAuto lets a segment's rules use them */
export function tagBox(el, values, suggestions, onChange, placeholder = 'Add a tag', pickAuto = false) {
  const auto = t => !pickAuto && M.AUTO_TAGS[t];
  const id = 'dl' + Math.random().toString(36).slice(2, 8);
  const draw = () => {
    el.innerHTML = `<div class="chips chipbox">${values.map((t, i) => `<span class="chip grey"${auto(t) ? ` title="${esc(auto(t))}">${esc(t)}` : `>${esc(t)}<button data-i="${i}" aria-label="Remove ${esc(t)}">×</button>`}</span>`).join('')}<input list="${id}" placeholder="${esc(placeholder)}"><datalist id="${id}">${suggestions.filter(s => !values.includes(s) && !auto(s)).map(s => `<option value="${esc(s)}">`).join('')}</datalist></div>`;
    const inp = $('input', el);
    const add = () => { const v = inp.value.trim().toLowerCase(); if (!v) return; inp.value = ''; if (auto(v)) toast(`“${v}” is added automatically, so it can’t be added by hand.`); else if (!values.includes(v)) { values.push(v); onChange(values); } draw(); $('input', el).focus(); };
    inp.onkeydown = e => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); } if (e.key === 'Backspace' && !inp.value && values.length && !auto(values[values.length - 1])) { values.pop(); onChange(values); draw(); $('input', el).focus(); } };
    inp.onchange = add;
    $$('[data-i]', el).forEach(b => b.onclick = () => { values.splice(+b.dataset.i, 1); onChange(values); draw(); });
  };
  draw();
}

/* "Introduced by": pick someone in the registry (they're linked) or type any name (kept as text) */
export function introLabels(exceptId) {
  const seen = new Map();
  for (const q of state.people) { if (q.id === exceptId) continue; const o = org(q.org_id); let l = M.fullName(q) + (o ? ' · ' + o.name : '');
    if (seen.has(l)) l += ' · ' + ((q.emails || [])[0] || M.fmtPhone((q.phones || [])[0]) || q.id.slice(0, 4)); seen.set(l, q.id); }
  return seen;
}
export function introField(el, p = {}, onChange) {
  const labels = introLabels(p.id), id = 'il' + Math.random().toString(36).slice(2, 8);
  const linked = p.introduced_by_id && person(p.introduced_by_id);
  const start = linked ? [...labels].find(([, v]) => v === linked.id)?.[0] || M.fullName(linked) : (p.introduced_by || '');
  el.innerHTML = `<input class="input" list="${id}" value="${esc(start)}" placeholder="Pick someone or type a name"><datalist id="${id}">${[...labels.keys()].sort((a, b) => a.localeCompare(b)).map(l => `<option value="${esc(l)}">`).join('')}</datalist><div class="small intro-link"></div>`;
  const inp = $('input', el), note = $('.intro-link', el);
  const value = () => { const v = inp.value.trim(), hit = labels.get(v); return hit ? { introduced_by_id: hit, introduced_by: null } : { introduced_by_id: null, introduced_by: v || null }; };
  const show = () => { const v = value(); note.innerHTML = v.introduced_by_id ? `<a class="link" href="#/p/${v.introduced_by_id}">Open their page</a>` : v.introduced_by ? '<span class="muted">Not in the registry, so it’s kept as a name.</span>' : ''; };
  show();
  inp.onchange = () => { show(); onChange && onChange(value()); };
  return { value };
}

/* ---------------- the list ---------------- */
function shown() {
  const q = view.q.trim().toLowerCase(), seg = view.seg && segment(view.seg);
  return state.people.filter(p => {
    if (view.tag && !(p.tags || []).includes(view.tag)) return false;
    if (seg && !M.matches(p, seg.rules, orgOf)) return false;
    if (!q) return true;
    const o = org(p.org_id);
    const by = p.introduced_by_id && person(p.introduced_by_id);
    return [M.fullName(p), p.title, p.city, o && o.name, by ? M.fullName(by) : p.introduced_by, ...(p.emails || []), ...(p.phones || []), ...(p.tags || [])].join(' ').toLowerCase().includes(q) || (/\d{4,}/.test(q.replace(/\D/g, '')) && (p.phones || []).some(n => n.includes(q.replace(/\D/g, ''))));
  }).sort(sorter());
}
// how the list is ordered: by a column, either way (click a column's heading to change it)
const SORTS = { name: p => M.fullName(p).toLowerCase(), org: p => { const o = org(p.org_id); return o ? o.name.toLowerCase() : ''; }, added: p => p.created_at || '', last: p => p.last_contact_at || '' };
const FIRST = { name: 1, org: 1, added: -1, last: -1 };   // (the way a column sorts when it's first clicked: dates newest first)
function sorter() {
  const key = SORTS[view.sort] ? view.sort : 'name', get = SORTS[key], d = view.dir === -1 ? -1 : 1;
  return (a, b) => { const x = get(a), y = get(b);
    if (!x !== !y) return x ? -1 : 1;   // (blanks always go last)
    return (x < y ? -1 : x > y ? 1 : 0) * d || M.fullName(a).localeCompare(M.fullName(b)); };
}
const day = iso => iso ? new Date(iso).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' }) : '';

export function peoplePage(main) {
  const tags = M.allTags(state.people);
  if (view.tag && !tags.includes(view.tag)) view.tag = ''; if (view.seg && !segment(view.seg)) view.seg = '';
  main.innerHTML = `
    <div class="head"><div><h1>People</h1><p>Everyone Foreign Tongues knows: customers, guests, boutiques, buyers, makers and consultants.</p></div>
      <div class="row"><a class="btn" href="#/import">Import a list</a><button class="btn primary" id="add"><i data-ic="make"></i>Add a person</button></div></div>
    <div class="toolbar">
      <input class="input" id="q" type="search" placeholder="Search name, email, phone, organization" value="${esc(view.q)}">
      <select class="input" id="tag"><option value="">All tags</option>${tags.map(t => `<option ${t === view.tag ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>
      <select class="input" id="seg"><option value="">No segment</option>${state.segments.map(s => `<option value="${s.id}" ${s.id === view.seg ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
      <span class="count grow" id="count"></span>
      <span class="row" id="bulk" hidden><button class="btn small" id="bTag">Add a tag</button><button class="btn small" id="bMail">Email them</button><button class="btn small danger" id="bDel" title="Deletes the selected people and their whole timelines from FT Comms.">Delete</button><button class="btn small ghost" id="bNone">Clear</button></span>
    </div>
    <div id="list"></div>`;
  const th = (k, label, cls = '') => `<th class="sortable ${cls} ${view.sort === k ? 'on' : ''}" data-sort="${k}" title="Sort by ${label.toLowerCase()}">${label}<span class="arrow">${view.sort === k ? (view.dir === -1 ? '↓' : '↑') : ''}</span></th>`;
  const draw = () => {
    const rows = shown();
    for (const id of [...picked]) if (!rows.some(p => p.id === id)) picked.delete(id);
    $('#count', main).textContent = picked.size ? `${picked.size} selected of ${rows.length}` : `${rows.length} ${rows.length === 1 ? 'person' : 'people'}`;
    $('#bulk', main).hidden = !picked.size;
    $('#list', main).innerHTML = !state.people.length
      ? `<div class="empty">Nobody here yet. Add a person, or <a href="#/import">import a list</a> from a spreadsheet.</div>`
      : !rows.length ? `<div class="empty">Nobody matches. Change the search or the filters.</div>`
      : `<table class="table ptable"><thead><tr><th class="sel"><input type="checkbox" id="allBox" aria-label="Select everyone shown" ${rows.every(p => picked.has(p.id)) ? 'checked' : ''}></th>${th('name', 'Name')}${th('org', 'Organization', 'opt')}<th class="opt">Tags</th><th>Email</th><th class="opt">Phone</th>${th('added', 'Added', 'opt')}${th('last', 'Last contact', 'opt')}</tr></thead><tbody>${rows.slice(0, 500).map(p => { const o = org(p.org_id);
          return `<tr data-id="${p.id}"><td class="sel"><input type="checkbox" data-pick ${picked.has(p.id) ? 'checked' : ''} aria-label="Select"></td><td class="name">${esc(M.fullName(p))}</td><td class="opt">${esc(o ? o.name : '')}${p.title ? `<div class="detail">${esc(p.title)}</div>` : ''}</td><td class="opt">${(p.tags || []).map(t => `<span class="chip grey">${esc(t)}</span>`).join('')}</td><td>${esc((p.emails || [])[0] || '')}${p.unsubscribed_at ? ' <span class="chip red">Unsubscribed</span>' : p.email_ok ? ' <span class="chip green">Marketing OK</span>' : ''}</td><td class="opt">${esc(M.fmtPhone((p.phones || [])[0]))}</td><td class="opt when">${esc(day(p.created_at))}</td><td class="opt when">${esc(M.ago(p.last_contact_at))}</td></tr>`; }).join('')}</tbody></table>${rows.length > 500 ? `<p class="muted small">Showing the first 500. Search or filter to narrow it down.</p>` : ''}`;
    const allBox = $('#allBox', main); if (allBox) allBox.onchange = () => { for (const p of rows) allBox.checked ? picked.add(p.id) : picked.delete(p.id); draw(); };
  };
  draw();
  $('#q', main).oninput = e => { view.q = e.target.value; remember(); draw(); };
  $('#tag', main).onchange = e => { view.tag = e.target.value; remember(); draw(); };
  $('#seg', main).onchange = e => { view.seg = e.target.value; remember(); draw(); };
  $('#list', main).onclick = e => { const h = e.target.closest('th[data-sort]');
    if (h) { const k = h.dataset.sort; view.dir = view.sort === k ? -view.dir : FIRST[k]; view.sort = k; remember(); draw(); return; }
    const box = e.target.closest('[data-pick]'), tr = e.target.closest('tr[data-id]'); if (!tr) return;
    if (box || e.target.closest('td.sel')) { const on = box ? box.checked : !picked.has(tr.dataset.id); on ? picked.add(tr.dataset.id) : picked.delete(tr.dataset.id); draw(); return; }
    location.hash = '#/p/' + tr.dataset.id; };
  $('#bNone', main).onclick = () => { picked.clear(); draw(); };
  $('#bTag', main).onclick = async () => {
    const m = modal(`<h3>Add a tag to ${picked.size} ${picked.size === 1 ? 'person' : 'people'}</h3><div id="tb"></div><div class="row end" style="margin-top:16px"><button class="btn primary" id="go">Add</button></div>`);
    const add = []; tagBox($('#tb', m.el), add, tags, () => {});
    $('#go', m.el).onclick = async () => { if (!add.length) return m.close();
      try { for (const id of picked) await listPerson(id, 'tags', add, []); toast('Tagged.'); } catch (er) { toast('Couldn’t tag everyone: ' + er.message, 'error'); }
      m.close(); peoplePage(main); };
  };
  $('#bDel', main).onclick = async () => {
    const n = picked.size, who = n === 1 ? M.fullName(person([...picked][0])) || '1 person' : n + ' people';
    if (!await confirmBox(`Delete ${who} and ${n === 1 ? 'their' : 'their whole'} timeline${n === 1 ? '' : 's'}? This can’t be undone.`, 'Delete', true)) return;
    let failed = 0; for (const id of [...picked]) { try { await remove('people', id); picked.delete(id); } catch (er) { failed++; } }
    toast(failed ? `Couldn’t delete ${failed}. Try again.` : (n === 1 ? 'Deleted.' : `Deleted ${n} people.`), failed ? 'error' : ''); peoplePage(main);
  };
  $('#bMail', main).onclick = async () => {
    try { const em = await create('emails', { kind: 'direct', to_ids: [...picked] }); picked.clear(); location.hash = '#/email/' + em.id; } catch (er) { toast('Couldn’t start the email: ' + er.message, 'error'); }
  };
  $('#add', main).onclick = () => newPerson();
}

export function newPerson(orgId) {
  const m = modal(`<h3>Add a person</h3><div class="stack">
    <div class="grid2"><label class="field"><span>First name</span><input class="input" id="f"></label><label class="field"><span>Last name</span><input class="input" id="l"></label></div>
    <div class="grid2"><label class="field"><span>Organization</span><select class="input" id="org"><option value="">None</option>${state.orgs.slice().sort((a, b) => a.name.localeCompare(b.name)).map(o => `<option value="${o.id}" ${o.id === orgId ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}<option value="+">New organization…</option></select></label>
      <label class="field"><span>Job title</span><input class="input" id="title"></label></div>
    <label class="field" id="newOrgF" hidden><span>Name of the new organization</span><input class="input" id="newOrg"></label>
    <div class="grid2"><label class="field"><span>Emails</span><input class="input" id="e" placeholder="Separate several with commas"></label><label class="field"><span>Phone numbers</span><input class="input" id="ph" type="tel" placeholder="Separate several with commas"></label></div>
    <div class="field"><span>Tags</span><div id="tags"></div></div>
    <div class="field"><span>Introduced by</span><div id="intro"></div></div>
    <div class="grid2"><label class="field"><span>City</span><input class="input" id="city"></label><label class="field"><span>Follow up on</span><input class="input" id="fu" type="date"></label></div>
    <label class="field"><span>Address</span><textarea class="input" id="addr" rows="2"></textarea></label>
    <label class="field"><span>Notes</span><textarea class="input" id="notes" rows="3"></textarea></label>
    <div class="field"><span>Marketing</span><p class="small muted">Only tick these when the person has agreed. Marketing email goes only to people with the first box ticked.</p>
      <div class="row"><label class="check"><input type="checkbox" id="eok">Agreed to marketing email</label><label class="check"><input type="checkbox" id="sok">Agreed to marketing texts</label></div></div>
    <div class="row end"><button class="btn ghost" id="no">Cancel</button><button class="btn primary" id="go">Add</button></div></div>`);
  m.el.classList.add('roomy');
  setTimeout(() => $('#f', m.el).focus(), 30);
  const tags = []; tagBox($('#tags', m.el), tags, M.allTags(state.people), () => {});
  const intro = introField($('#intro', m.el));
  const orgSel = $('#org', m.el);
  orgSel.onchange = () => { const nw = orgSel.value === '+'; $('#newOrgF', m.el).hidden = !nw; if (nw) $('#newOrg', m.el).focus(); };
  $('#no', m.el).onclick = () => m.close();
  let going = false;
  const go = async () => {
    if (going) return;
    const v = id => $(id, m.el).value.trim();
    const emails = M.list(v('#e'), M.normEmail), phones = M.list(v('#ph'), M.normPhone), first = v('#f'), last = v('#l');
    if (!first && !last && !emails.length && !phones.length) return toast('Enter a name, an email or a phone number.', 'error');
    const bad = emails.find(x => !M.okEmail(x)); if (bad) return toast(`“${bad}” doesn’t look like an email address.`, 'error');
    const dup = state.people.find(p => emails.some(x => (p.emails || []).includes(x)) || phones.some(x => (p.phones || []).includes(x)));
    if (dup) { m.close(); toast(`${M.fullName(dup)} already has that ${emails.some(x => (dup.emails || []).includes(x)) ? 'email' : 'phone number'}.`); location.hash = '#/p/' + dup.id; return; }
    if (orgSel.value === '+' && !v('#newOrg')) return toast('Enter a name for the new organization, or pick another.', 'error');
    going = true;
    try {
      let org_id = orgSel.value || null;
      if (org_id === '+') { const name = v('#newOrg'), had = state.orgs.find(o => o.name.toLowerCase() === name.toLowerCase()); org_id = had ? had.id : (await create('orgs', { name })).id; }
      const now = new Date().toISOString(), eok = $('#eok', m.el).checked, sok = $('#sok', m.el).checked;
      const p = await create('people', { first_name: first, last_name: last, emails, phones, org_id, title: v('#title'), city: v('#city'), follow_up: $('#fu', m.el).value || null, ...intro.value(), address: v('#addr'), notes: v('#notes'), tags: [...tags],
        email_ok: eok, email_ok_at: eok ? now : null, sms_ok: sok, sms_ok_at: sok ? now : null });
      m.close(); location.hash = '#/p/' + p.id;
    } catch (er) { going = false; toast('Couldn’t add them: ' + er.message, 'error'); }
  };
  $('#go', m.el).onclick = go;
  m.el.onkeydown = e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox' && !e.target.closest('.chipbox') && !e.target.closest('#intro')) go(); };
}

/* what came with a person from another system (kept as it was exported), as a small panel */
function came(p) {
  const s = p.ext && p.ext.squarespace; if (!s) return '';
  const day = v => v ? new Date(v).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' }) : '';
  const rows = [['Added there', day(s.created_on)], ['Email subscriber since', day(s.email_subscriber_since)], ['How they subscribed', s.email_subscriber_source], ['Mailing lists', (s.mailing_lists || []).join(', ')],
    ['Orders', s.orders ? `${s.orders}, $${Number(s.total).toFixed(2)} in total` : ''], ['Had a store account', s.has_account ? 'Yes' : '']].filter(r => r[1]);
  return rows.length ? `<div class="panel"><h3>From Squarespace</h3><table class="table"><tbody>${rows.map(r => `<tr><td class="when">${esc(r[0])}</td><td>${esc(r[1])}</td></tr>`).join('')}</tbody></table></div>` : '';
}

/* ---------------- one person ---------------- */
export async function personPage(main, id) {
  const p = person(id);
  if (!p) { main.innerHTML = `<a class="backlink" href="#/people"><i data-ic="back"></i>People</a><div class="empty">This person isn’t in the registry any more.</div>`; return; }
  const save = async patch => { try { await update('people', id, patch); return true; } catch (er) { toast('Couldn’t save: ' + er.message, 'error'); return false; } };
  main.innerHTML = `
    <a class="backlink" href="#/people"><i data-ic="back"></i>People</a>
    <div class="head"><div class="grow"><h1 id="nm">${esc(M.fullName(p))}</h1><p id="sub"></p></div>
      <div class="row"><button class="btn" id="mail">Write an email</button><button class="btn danger" id="del">Delete</button></div></div>
    <div class="two-col">
      <div>
        <div class="panel"><h3>Details</h3><div class="stack">
          <div class="grid2"><label class="field"><span>First name</span><input class="input" data-f="first_name" value="${esc(p.first_name)}"></label><label class="field"><span>Last name</span><input class="input" data-f="last_name" value="${esc(p.last_name)}"></label></div>
          <div class="grid2"><label class="field"><span>Organization</span><select class="input" id="org"><option value="">None</option>${state.orgs.map(o => `<option value="${o.id}" ${o.id === p.org_id ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}<option value="+">New organization…</option></select><a class="link small" id="orgLink" hidden>Open its page</a></label>
            <label class="field"><span>Job title</span><input class="input" data-f="title" value="${esc(p.title)}"></label></div>
          <label class="field"><span>Emails</span><input class="input" id="emails" value="${esc((p.emails || []).join(', '))}" placeholder="Separate several with commas"></label>
          <label class="field"><span>Phone numbers</span><input class="input" id="phones" value="${esc((p.phones || []).map(M.fmtPhone).join(', '))}" placeholder="Separate several with commas"></label>
          <div class="grid2"><label class="field"><span>City</span><input class="input" data-f="city" value="${esc(p.city)}"></label>
            <label class="field"><span>Follow up on</span><input class="input" data-f="follow_up" type="date" value="${esc(p.follow_up || '')}"></label></div>
          <label class="field"><span>Address</span><textarea class="input" data-f="address" rows="3" style="min-height:0">${esc(p.address || '')}</textarea></label>
          <div class="field"><span>Tags</span><div id="tags"></div></div>
          <div class="field"><span>Introduced by</span><div id="intro"></div></div>
          <div id="introduced">${(() => { const kids = state.people.filter(x => x.introduced_by_id === p.id), orgs = state.orgs.filter(x => x.introduced_by_id === p.id); return kids.length || orgs.length ? `<div class="field"><span>Introduced by ${esc(p.first_name || M.fullName(p))}</span><div class="chips">${kids.map(x => `<a class="chip grey" href="#/p/${x.id}">${esc(M.fullName(x))}</a>`).join('')}${orgs.map(x => `<a class="chip type" href="#/o/${x.id}">${esc(x.name)}</a>`).join('')}</div></div>` : ''; })()}</div>
          <label class="field"><span>Notes</span><textarea class="input" data-f="notes" rows="3">${esc(p.notes)}</textarea></label>
        </div></div>
        <div class="panel"><h3>Marketing</h3><p class="small muted">Only tick these when the person has agreed. Marketing email is sent only to people with the first box ticked.</p>
          <div class="stack"><label class="check"><input type="checkbox" id="eok" ${p.email_ok && !p.unsubscribed_at ? 'checked' : ''}>Agreed to marketing email</label>
          <label class="check"><input type="checkbox" id="sok" ${p.sms_ok ? 'checked' : ''}>Agreed to marketing texts</label>
          <span class="small muted" id="cnote"></span></div></div>
        ${came(p)}
      </div>
      <div class="panel"><div class="row between"><h3>Timeline</h3><span class="row"><button class="btn small" data-add="note">Add a note</button><button class="btn small" data-add="call">Log a call</button><button class="btn small" data-add="meeting">Log a meeting</button><button class="btn small" data-add="text_out">Log a text</button></span></div><div class="tl" id="tl"><p class="muted small">Loading</p></div></div>
    </div>`;
  const head = () => { const q = person(id), o = org(q.org_id); $('#nm', main).textContent = M.fullName(q); const ol = $('#orgLink', main); ol.hidden = !o; if (o) ol.href = '#/o/' + o.id;
    $('#sub', main).textContent = [q.title, o && o.name, q.city, q.follow_up ? 'Follow up: ' + new Date(q.follow_up + 'T12:00').toLocaleDateString([], { month: 'short', day: 'numeric' }) : '', 'Last contact: ' + M.ago(q.last_contact_at).toLowerCase(), q.source !== 'manual' ? 'Source: ' + q.source : ''].filter(Boolean).join(' · ');
    $('#cnote', main).textContent = q.unsubscribed_at ? `Unsubscribed on ${new Date(q.unsubscribed_at).toLocaleDateString()}.` : q.email_ok && q.email_ok_at ? `Agreed to email on ${new Date(q.email_ok_at).toLocaleDateString()}.` : ''; };
  head();
  const now = () => person(id) || p;
  // the plain fields: each saves on its own, follows other people's saves, and asks before replacing a change made meanwhile
  const form = liveForm(main, { row: now, save: async (f, v) => { const ok = await save({ [f]: f === 'follow_up' ? (v || null) : v }); if (f === 'follow_up') refreshCount(); head(); return ok; } });
  // emails, phones and tags save as "add these, remove those", so two people changing them at once both keep theirs
  const base = { emails: [...(p.emails || [])], phones: [...(p.phones || [])], tags: [...(p.tags || [])] };
  const saveList = async (col, next) => { const add = next.filter(x => !base[col].includes(x)), rm = base[col].filter(x => !next.includes(x));
    if (!add.length && !rm.length) return now()[col] || [];
    try { const r = await listPerson(id, col, add, rm); base[col] = [...(r[col] || [])]; return base[col]; } catch (er) { toast('Couldn’t save: ' + er.message, 'error'); return null; } };
  $('#emails', main).onchange = async e => { const l = M.list(e.target.value, M.normEmail), bad = l.find(x => !M.okEmail(x));
    if (bad) return toast(`“${bad}” doesn’t look like an email address.`, 'error');
    const dup = state.people.find(x => x.id !== id && l.some(a => (x.emails || []).includes(a))); if (dup) toast(`${M.fullName(dup)} has the same email. They may be the same person.`);
    const r = await saveList('emails', l); if (r) e.target.value = r.join(', '); head(); };
  $('#phones', main).onchange = async e => { const r = await saveList('phones', M.list(e.target.value, M.normPhone)); if (r) e.target.value = r.map(M.fmtPhone).join(', '); head(); };
  let orgBase = p.org_id || '';
  $('#org', main).onchange = async e => { let v = e.target.value;
    if (v === '+') { const name = await promptBox('Name of the organization', { yes: 'Add' }); if (!name || !name.trim()) { e.target.value = now().org_id || ''; return; }
      try { const o = await create('orgs', { name: name.trim() }); v = o.id; e.target.insertBefore(new Option(o.name, o.id), e.target.lastElementChild); e.target.value = v; } catch (er) { return toast('Couldn’t add it: ' + er.message, 'error'); } }
    const remote = now().org_id || '', nameOf = x => (org(x) || {}).name || 'none';
    if (!await okToReplace('the organization', nameOf(orgBase), nameOf(remote), nameOf(v))) { e.target.value = remote; orgBase = remote; return; }
    await save({ org_id: v || null }); orgBase = v; head(); };
  const drawTags = () => tagBox($('#tags', main), [...(now().tags || [])], M.allTags(state.people), v => saveList('tags', [...v]));
  const drawIntro = () => introField($('#intro', main), now(), v => save(v));
  drawTags(); drawIntro();
  $('#eok', main).onchange = async e => { await save(e.target.checked ? { email_ok: true, email_ok_at: new Date().toISOString(), unsubscribed_at: null } : { email_ok: false }); head(); };
  $('#sok', main).onchange = async e => { await save({ sms_ok: e.target.checked, sms_ok_at: e.target.checked ? new Date().toISOString() : null }); };
  // someone else saved: bring everything on screen up to date, except what's being typed in
  const refresh = () => { const q = person(id); if (!q) { toast('Someone else deleted this person.'); location.hash = '#/people'; return; }
    form.refresh();
    const em = $('#emails', main), ph = $('#phones', main), os = $('#org', main);
    if (!isTyping(em)) { em.value = (q.emails || []).join(', '); base.emails = [...(q.emails || [])]; }
    if (!isTyping(ph)) { ph.value = (q.phones || []).map(M.fmtPhone).join(', '); base.phones = [...(q.phones || [])]; }
    if (!isTyping($('#tags', main))) { base.tags = [...(q.tags || [])]; drawTags(); }
    if (!isTyping($('#intro', main))) drawIntro();
    if (!isTyping(os)) { if (q.org_id && !os.querySelector(`option[value="${q.org_id}"]`)) { const o = org(q.org_id); if (o) os.insertBefore(new Option(o.name, o.id), os.lastElementChild); } os.value = q.org_id || ''; orgBase = q.org_id || ''; }
    $('#eok', main).checked = !!(q.email_ok && !q.unsubscribed_at); $('#sok', main).checked = !!q.sms_ok;
    head(); };
  let tlT = 0;
  setLive((table, ev, row) => {
    if (!main.isConnected) return;
    if (table === 'ftc_people' && row.id === id) refresh();
    else if (table === 'ftc_orgs') head();
    else if (table === 'ftc_timeline' && (ev === 'DELETE' || row.person_id === id)) { clearTimeout(tlT); tlT = setTimeout(() => { drawTl(); head(); }, 250); }
  });
  $('#mail', main).onclick = async () => { if (!(person(id).emails || []).length) return toast('Add an email address first.', 'error');
    try { const em = await create('emails', { kind: 'direct', to_ids: [id] }); location.hash = '#/email/' + em.id; } catch (er) { toast('Couldn’t start the email: ' + er.message, 'error'); } };
  $('#del', main).onclick = async () => { if (!await confirmBox(`Delete ${M.fullName(person(id))} and their whole timeline? This can’t be undone.`, 'Delete', true)) return;
    try { await remove('people', id); location.hash = '#/people'; } catch (er) { toast('Couldn’t delete: ' + er.message, 'error'); } };

  const tl = $('#tl', main);
  let shown = [];
  const drawTl = async () => {
    let rows; try { rows = await timeline(id); } catch (er) { tl.innerHTML = `<p class="muted small">Couldn’t load the timeline: ${esc(er.message)}</p>`; return; }
    if (!tl.isConnected) return;
    tl.innerHTML = rows.length ? rows.map(r => { const rich = r.meta && r.meta.rich, can = EDITABLE.includes(r.kind);
      return `<div class="tl-item${can ? ' can-edit' : ''}" data-id="${r.id}"><div class="tl-when">${esc(M.when(r.at))}</div><div${can ? ' data-edit title="Click to edit"' : ''}><span class="chip ${/_in$/.test(r.kind) ? 'blue' : /_out$/.test(r.kind) ? 'green' : r.kind === 'note' ? 'grey' : 'amber'}">${esc(M.KINDS[r.kind] || r.kind)}</span>${rich ? '' : ` <strong>${esc(r.summary)}</strong>`}${entryBody(r)}</div><span class="tl-acts">${can ? `<button class="x" data-ed aria-label="Edit this entry" title="Edit">${PEN}</button>` : ''}<button class="x" data-rm="${r.id}" aria-label="Remove this entry" title="Remove">×</button></span></div>`; }).join('') : `<p class="muted small">Nothing yet. Emails sent from FT Comms show up here by themselves; add notes, calls and texts with the buttons above.</p>`;
    shown = rows;
  };
  drawTl();
  tl.onclick = async e => {
    if (e.target.closest('a')) return;
    const ed = e.target.closest('[data-ed], [data-edit]');
    if (ed && !getSelection().toString()) { const r = shown.find(x => x.id === +ed.closest('.tl-item').dataset.id); if (r) entryBox(id, r, () => { drawTl(); head(); }); return; }
    const b = e.target.closest('[data-rm]'); if (!b) return; if (!await confirmBox('Remove this entry from the timeline?', 'Remove', true)) return;
    try { await removeEntry(+b.dataset.rm); drawTl(); } catch (er) { toast('Couldn’t remove it: ' + er.message, 'error'); } };
  $$('[data-add]', main).forEach(b => b.onclick = () => entryBox(id, { kind: b.dataset.add }, () => { drawTl(); head(); }));
}

/* add or change a timeline entry by hand: a note, call, meeting or text, with formatting */
const EDITABLE = ['note', 'call', 'meeting', 'text_out', 'text_in'];
const PEN = '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.5 3l2.5 2.5L6 12.5l-3 .5.5-3z"/></svg>';
const local = iso => { const d = iso ? new Date(iso) : new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
function entryBox(personId, r, done) {
  const isNew = !r.id, text = /^text_/.test(r.kind);
  const label = isNew ? { note: 'Add a note', call: 'Log a call', meeting: 'Log a meeting', text_out: 'Log a text' }[r.kind] : `Edit this ${{ note: 'note', call: 'call', meeting: 'meeting', text_out: 'text', text_in: 'text' }[r.kind]}`;
  const m = modal(`<h3>${label}</h3><div class="stack">
    <div class="row between" style="flex-wrap:wrap;gap:12px">${text ? `<div class="seg" id="dir"><button class="${r.kind !== 'text_in' ? 'on' : ''}" data-k="text_out">I sent it</button><button class="${r.kind === 'text_in' ? 'on' : ''}" data-k="text_in">They sent it</button></div>` : '<span></span>'}
      <label class="row small muted">When <input class="input" id="at" type="datetime-local" value="${local(r.at)}" style="width:auto"></label></div>
    <div class="field"><span>${r.kind === 'note' ? 'Note' : 'What was said'}</span><div id="ed"></div></div>
    <div class="row end"><button class="btn ghost" id="no">Cancel</button><button class="btn primary" id="go">Save</button></div></div>`);
  m.el.classList.add('roomy', 'entry');
  const ed = richEditor($('#ed', m.el), isNew ? '' : asHtml(r), r.kind === 'note' ? 'Write a note. Type “- ” for a bulleted list.' : '');
  setTimeout(() => ed.focus(), 30);
  let k = r.kind;
  $$('#dir button', m.el).forEach(x => x.onclick = () => { k = x.dataset.k; $$('#dir button', m.el).forEach(y => y.classList.toggle('on', y === x)); });
  $('#no', m.el).onclick = () => m.close();
  const save = async () => {
    const plain = ed.text(), html = ed.html();
    if (!plain) { if (isNew) return m.close(); return toast('There’s nothing written. To get rid of the entry, use × in the timeline.', 'error'); }
    const atV = $('#at', m.el).value, at = atV ? new Date(atV).toISOString() : new Date().toISOString();
    const row = { kind: k, at, summary: plain.split('\n')[0].replace(/^• /, '').slice(0, 90), body: html, meta: { ...(r.meta || {}), rich: true } };
    if (!isNew) { let cur = null; try { cur = await entry(r.id); } catch (er) {}
      if (!cur) { toast('Someone else removed this entry while you were editing it.', 'error'); m.close(); done(); return; }
      if ((cur.body || '') !== (r.body || '') || cur.kind !== r.kind) {
        if (!await confirmBox('Someone else changed this entry while you were editing it. Replace their version with yours?', 'Use mine')) return; } }
    try { isNew ? await addEntry({ person_id: personId, ...row }) : await updateEntry(r.id, row); m.close(); done(); }
    catch (er) { toast('Couldn’t save: ' + er.message, 'error'); }
  };
  $('#go', m.el).onclick = save;
  m.el.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save(); } });
}
