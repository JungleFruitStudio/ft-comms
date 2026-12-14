// Email: the list (emails, templates and the automatic emails), and the composer where an email is built from blocks,
// previewed in the Foreign Tongues layout, tested, scheduled and sent.
// Kinds: Marketing goes to a segment or a picked group, only to people who agreed to it, with an unsubscribe link.
// Direct is a personal note to a few people (25 at most), with no consent needed and no footer. Automatic emails
// (kind 'auto', with an auto_key) are sent by FT Comms itself, like the Mending Nights confirmation.
// The layout lives in render.mjs and is the same one the server sends, so the preview is what people get.
import { state, person, org, segment, emailById, eventById, create, update, remove, api, isAdmin, sb, saveSetting } from './db.js';
import { $, $$, esc, toast, confirmBox, busy, modal, promptBox, menu } from './ui.js';
import { richEditor } from './rich.js';
import { renderEmail, renderText, blocksOf, fieldsFor } from './render.mjs';
import * as M from './model.js';

const orgOf = id => org(id);
const DIRECT_MAX = 25;
const AUTO = { mending_nights_confirmation: { name: 'Mending Nights confirmation', when: 'Sent right away when someone joins the Mending Nights guest list on foreigntongues.com.', fields: '{{first_name}}, and {{answers_link}} for the link to the two quick questions', sample: { answers_link: 'https://foreigntongues.com/pages/mending-nights-thank-you' } } };
const BLOCK_NAMES = { heading: 'Heading', text: 'Text', image: 'Image', button: 'Button', product: 'Product', divider: 'Line', spacer: 'Space' };
const newId = () => Math.random().toString(36).slice(2, 10);
const freshBlocks = bs => (bs || []).map(b => ({ ...b, id: newId() }));
const STARTER = () => [{ id: newId(), type: 'heading', text: '' }, { id: newId(), type: 'text', html: '<p>Hi {{first_name}},</p>' }];
const isAuto = e => e.kind === 'auto';
const kindLabel = e => isAuto(e) ? 'Automatic' : e.kind === 'marketing' ? 'Marketing' : 'Direct';
const at = iso => new Date(iso).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/* ================= the list ================= */
let tab = 'emails';
export function emailPage(main) {
  const all = state.emails;
  const emails = all.filter(e => !e.is_template && !isAuto(e)).sort((a, b) => (b.send_at || b.sent_at || b.updated_at).localeCompare(a.send_at || a.sent_at || a.updated_at));
  const templates = all.filter(e => e.is_template).sort((a, b) => tName(a).localeCompare(tName(b)));
  const autos = all.filter(isAuto);
  const status = e => e.status === 'sent' ? `<span class="chip green">Sent to ${(e.stats && e.stats.sent) || 0}</span>` : e.status === 'failed' ? '<span class="chip red">Failed</span>'
    : e.status === 'sending' ? '<span class="chip amber">Sending</span>' : e.status === 'scheduled' ? `<span class="chip blue">Scheduled · ${esc(at(e.send_at))}</span>` : '<span class="chip grey">Draft</span>';
  main.innerHTML = `
    <div class="head"><div><h1>Email</h1><p>Build emails from blocks in the Foreign Tongues layout, send them now or later, and keep the good ones as templates.</p></div>
      <div class="row">${templates.length ? '<button class="btn" id="fromT">From a template</button>' : ''}<button class="btn primary" id="add"><i data-ic="make"></i>New email</button></div></div>
    <div class="tabs" id="etabs"><button data-t="emails" class="${tab === 'emails' ? 'on' : ''}">Emails<span class="n">${emails.length}</span></button><button data-t="templates" class="${tab === 'templates' ? 'on' : ''}">Templates<span class="n">${templates.length}</span></button><button data-t="auto" class="${tab === 'auto' ? 'on' : ''}">Automatic<span class="n">${autos.length}</span></button></div>
    <div id="elist"></div>`;
  const list = $('#elist', main);
  if (tab === 'emails') list.innerHTML = emails.length ? `<table class="table ptable"><thead><tr><th>Subject</th><th>Kind</th><th>To</th><th>Status</th><th class="opt">Last change</th></tr></thead><tbody>${emails.map(e => `<tr data-id="${e.id}"><td class="name">${esc(e.subject || 'No subject')}</td><td><span class="chip type">${kindLabel(e)}</span></td><td>${esc(toLabel(e))}</td><td>${status(e)}</td><td class="opt when">${esc(M.when(e.sent_at || e.updated_at))}</td></tr>`).join('')}</tbody></table>` : `<div class="empty">No emails yet. Start one with New email.</div>`;
  if (tab === 'templates') list.innerHTML = templates.length ? `<div class="tpl-grid">${templates.map(e => `<div class="tpl" data-id="${e.id}"><div class="tpl-thumb"><iframe tabindex="-1" aria-hidden="true" loading="lazy" srcdoc="${esc(preview(e, null))}"></iframe></div><div class="tpl-foot"><div><div class="tpl-name">${esc(tName(e))}</div><div class="small muted">${kindLabel(e)} · ${esc(e.subject || 'No subject')}</div></div><div class="row"><button class="btn small" data-edit>Edit</button><button class="btn small primary" data-use>Use</button></div></div></div>`).join('')}</div>` : `<div class="empty">No templates yet. In any email, press “Save as template” to keep its layout and words for next time.</div>`;
  if (tab === 'auto') {
    const mn = state.settings.mending_nights || {};
    list.innerHTML = `<table class="table ptable"><thead><tr><th>Email</th><th>When it goes out</th><th class="opt">Subject</th></tr></thead><tbody>${autos.map(e => { const a = AUTO[e.auto_key] || { name: e.auto_key, when: '' };
      return `<tr data-id="${e.id}"><td class="name">${esc(a.name)}</td><td>${esc(a.when)}</td><td class="opt">${esc(e.subject)}</td></tr>`; }).join('')}</tbody></table>
      <div class="panel" style="margin-top:16px"><h3>Test inbox</h3><p class="small muted">While an address is set here, every Mending Nights confirmation goes to it instead of to the person who signed up, with their address in the subject. Clear it when the page goes live.</p>
        <div class="row"><input class="input grow" id="tInbox" type="email" placeholder="No test inbox: confirmations go to the guests" value="${esc(mn.test_inbox || '')}" ${isAdmin() ? '' : 'disabled'} style="max-width:420px"><button class="btn" id="tSave" ${isAdmin() ? '' : 'disabled'}>Save</button></div>
        ${isAdmin() ? '' : '<p class="small muted">Only admins can change this.</p>'}</div>`;
    const s = $('#tSave', list); if (s) s.onclick = async () => { const v = $('#tInbox', list).value.trim();
      if (v && !M.okEmail(v)) return toast('That isn’t an email address.', 'error');
      try { const cur = { ...(state.settings.mending_nights || {}) }; if (v) cur.test_inbox = v; else delete cur.test_inbox; await saveSetting('mending_nights', cur); toast(v ? 'Confirmations go to ' + v + ' for now.' : 'Confirmations go to the guests again.'); } catch (er) { toast('Couldn’t save: ' + er.message, 'error'); } };
  }
  $$('#etabs button', main).forEach(b => b.onclick = () => { tab = b.dataset.t; emailPage(main); });
  $('#add', main).onclick = async () => { try { const e = await create('emails', { kind: 'marketing', blocks: STARTER() }); location.hash = '#/email/' + e.id; } catch (er) { toast('Couldn’t start one: ' + er.message, 'error'); } };
  const ft = $('#fromT', main); if (ft) ft.onclick = () => pickTemplate();
  list.onclick = async ev => {
    const tpl = ev.target.closest('.tpl'), tr = ev.target.closest('tr[data-id]');
    if (tpl) { const e = emailById(tpl.dataset.id); if (ev.target.closest('[data-use]')) return useTemplate(e); location.hash = '#/email/' + e.id; return; }
    if (tr) location.hash = '#/email/' + tr.dataset.id;
  };
}
const tName = e => (e.stats && e.stats.template_name) || e.subject || 'Untitled template';
async function useTemplate(t) {
  try { const e = await create('emails', { kind: t.kind === 'direct' ? 'direct' : 'marketing', subject: t.subject, preheader: t.preheader || '', blocks: freshBlocks(blocksOf(t)), body: t.body || '' }); location.hash = '#/email/' + e.id; toast('Started from “' + tName(t) + '”.'); }
  catch (er) { toast('Couldn’t start it: ' + er.message, 'error'); }
}
function pickTemplate() {
  const ts = state.emails.filter(e => e.is_template);
  const m = modal(`<h2>Start from a template</h2><div class="stack" style="margin-top:14px">${ts.map(t => `<button class="btn wide" data-id="${t.id}" style="justify-content:space-between"><span>${esc(tName(t))}</span><span class="small muted">${esc(t.subject || '')}</span></button>`).join('')}</div>`);
  m.el.onclick = e => { const b = e.target.closest('[data-id]'); if (!b) return; m.close(); useTemplate(emailById(b.dataset.id)); };
}

function toLabel(e) {
  const s = e.segment_id && segment(e.segment_id);
  if (s) return 'Segment: ' + s.name;
  const n = (e.to_ids || []).length; if (!n) return 'Nobody yet';
  if (n === 1) { const p = person(e.to_ids[0]); return p ? M.fullName(p) : '1 person'; }
  return n + ' people';
}
// who an email would go to right now, and who is left out and why
function audience(e) {
  const s = e.segment_id && segment(e.segment_id);
  const pool = s ? state.people.filter(p => M.matches(p, s.rules, orgOf)) : (e.to_ids || []).map(person).filter(Boolean);
  const out = { to: [], noEmail: 0, noConsent: 0 };
  for (const p of pool) {
    if (!(p.emails || []).length) out.noEmail++;
    else if (e.kind === 'marketing' && !(p.email_ok && !p.unsubscribed_at)) out.noConsent++;
    else out.to.push(p);
  }
  return out;
}
// the email as someone will see it (the same layout the server sends)
function preview(e, who) {
  const sender = state.settings.sender || {}, a = AUTO[e.auto_key];
  const fields = fieldsFor(who || { first_name: '' }, a ? a.sample : {});
  if (!who) fields.first_name = (state.me && (state.me.name || '').split(' ')[0]) || 'there';
  const foot = e.kind === 'direct' ? {} : { reason: isAuto(e) ? 'You’re getting this because you joined the Mending Nights guest list on foreigntongues.com.' : 'You’re getting this because you agreed to hear from Foreign Tongues.', address: sender.address || 'Your postal address (add it in Settings)', unsubscribe: '#' };
  return renderEmail({ subject: e.subject, preheader: e.preheader, blocks: blocksOf(e) }, fields, foot);
}

/* ================= the composer ================= */
export function composePage(main, id) {
  const e = emailById(id);
  if (!e) { main.innerHTML = `<a class="backlink" href="#/email"><i data-ic="back"></i>Email</a><div class="empty">This email has been deleted.</div>`; return; }
  if (e.status === 'sent' || e.status === 'sending') return sentPage(main, e);
  if (e.status === 'scheduled') return scheduledPage(main, e);
  if (!Array.isArray(e.blocks) || !e.blocks.length) e.blocks = blocksOf(e).length ? blocksOf(e) : STARTER();
  const B = e.blocks, auto = isAuto(e), tpl = !!e.is_template, a = AUTO[e.auto_key];
  const sender = state.settings.sender || {};

  let t = 0; const save = patch => { Object.assign(e, patch); clearTimeout(t); t = setTimeout(async () => { try { await update('emails', id, patch); } catch (er) { toast('Couldn’t save: ' + er.message, 'error'); } }, 500); };
  const saveBlocks = () => { save({ blocks: B, body: renderText({ blocks: B }, fieldsFor(null)).slice(0, 8000) }); drawPreview(); };
  const flush = async () => { clearTimeout(t); await update('emails', id, { subject: e.subject, preheader: e.preheader || '', blocks: B, body: e.body || '', kind: e.kind, segment_id: e.segment_id, to_ids: e.to_ids }); };

  const title = auto ? esc(a ? a.name : 'Automatic email') : tpl ? `Template: ${esc(tName(e))}` : e.status === 'failed' ? 'Email <em>(not sent)</em>' : 'New email';
  main.innerHTML = `
    <a class="backlink" href="#/email"><i data-ic="back"></i>Email</a>
    <div class="head"><div><h1>${title}</h1>${auto && a ? `<p>${esc(a.when)} Changes are saved as you type and used from the next one on.</p>` : tpl ? '<p>Changes are saved as you type. “Use” on the Templates tab starts a new email from it.</p>' : ''}</div>
      <div class="row">${tpl ? '<button class="btn" id="rename">Rename</button>' : ''}${auto ? '' : `<button class="btn danger" id="del">${tpl ? 'Delete template' : 'Delete draft'}</button>`}</div></div>
    ${e.status === 'failed' ? `<div class="notice">The last try failed: ${esc((e.stats && e.stats.error) || 'unknown reason')}. Nothing was marked as sent beyond what the timeline shows.</div>` : ''}
    <div class="compose">
      <div class="compose-edit">
        <div class="panel"><div class="stack">
          ${auto ? '' : `<div class="field"><span>Kind</span><div><div class="seg" id="kind"><button data-k="marketing" class="${e.kind === 'marketing' ? 'on' : ''}">Marketing</button><button data-k="direct" class="${e.kind === 'direct' ? 'on' : ''}">Direct</button></div>
            <div class="small muted" id="kindNote" style="margin-top:7px"></div></div></div>`}
          ${auto || tpl ? '' : `<label class="field"><span>To</span><select class="input" id="to"><option value="">${(e.to_ids || []).length && !e.segment_id ? esc(toLabel({ ...e, segment_id: null })) + ' (picked)' : 'Choose a segment'}</option>${state.segments.map(s => `<option value="${s.id}" ${s.id === e.segment_id ? 'selected' : ''}>Segment: ${esc(s.name)}</option>`).join('')}${state.events.length ? `<optgroup label="From FT Events">${state.events.map(v => `<option value="ev:${v.id}:guest">Guests of ${esc(v.name)}</option><option value="ev:${v.id}:team">Team of ${esc(v.name)}</option>`).join('')}</optgroup>` : ''}</select></label>
          <div class="small muted" id="aud"></div>`}
          <label class="field"><span>Subject</span><input class="input" id="subj" value="${esc(e.subject)}"></label>
          <label class="field"><span>Preview text</span><input class="input" id="pre" value="${esc(e.preheader || '')}" placeholder="The short line shown next to the subject in the inbox"></label>
        </div></div>

        <div id="blocks" class="blocks"></div>
        <div class="add-bar" id="addBar"><span class="small muted">Add</span>${Object.entries(BLOCK_NAMES).map(([k, v]) => `<button class="btn small" data-add="${k}">${v}</button>`).join('')}</div>
        <p class="small muted">${a ? 'Fill-ins: ' + esc(a.fields) + '.' : '<code>{{first_name}}</code> becomes each person’s first name (or “there” when there isn’t one).'}</p>

        <div class="panel compose-actions"><div class="row end">
          <button class="btn" id="test">Send a test to me</button>
          ${auto || tpl ? '' : '<button class="btn" id="asTpl">Save as template</button><button class="btn" id="sched">Schedule</button><button class="btn primary" id="send">Send</button>'}
        </div></div>
      </div>
      <div class="compose-preview"><div class="panel">
        <div class="row between"><h3>Preview</h3><div class="seg" id="pvSize"><button data-w="desktop" class="on">Desktop</button><button data-w="phone">Phone</button></div></div>
        <p class="small muted" id="pvNote"></p>
        <div class="pv-frame" id="pvWrap"><iframe id="pv" title="Email preview"></iframe></div>
      </div></div>
    </div>`;

  /* ---------- blocks ---------- */
  const editors = new Map();
  const drawBlocks = () => {
    const wrap = $('#blocks', main); editors.clear();
    const gap = i => `<div class="blk-gap"><button class="blk-ins" data-ins="${i}" title="Add a block here" aria-label="Add a block here">+</button></div>`;
    wrap.innerHTML = B.map((b, i) => (i ? gap(i) : '') + `<div class="blk" data-i="${i}" data-id="${esc(b.id || '')}">
      <div class="blk-head"><span class="blk-name">${BLOCK_NAMES[b.type] || b.type}</span><div class="row"><button class="btn small ghost" data-up ${i ? '' : 'disabled'} title="Move up" aria-label="Move up">↑</button><button class="btn small ghost" data-down ${i < B.length - 1 ? '' : 'disabled'} title="Move down" aria-label="Move down">↓</button><button class="btn small ghost" data-x title="Remove this block" aria-label="Remove this block">Remove</button></div></div>
      <div class="blk-body">${blockForm(b, i)}</div></div>`).join('') || '<div class="empty">Nothing in this email yet. Add a block below.</div>';
    B.forEach((b, i) => {
      if (b.type !== 'text') return;
      const box = $(`.blk[data-i="${i}"] .rt-host`, wrap), ed = richEditor(box, b.html || '', 'Write here');
      ed.area.addEventListener('input', () => { b.html = ed.html(); saveBlocks(); });
      editors.set(i, ed);
    });
  };
  const blockForm = (b, i) => {
    switch (b.type) {
      case 'heading': return `<div class="row"><input class="input grow" data-f="text" value="${esc(b.text || '')}" placeholder="A headline"><div class="seg" data-seg="size"><button data-v="large" class="${b.size !== 'small' ? 'on' : ''}">Large</button><button data-v="small" class="${b.size === 'small' ? 'on' : ''}">Small</button></div></div>`;
      case 'text': return '<div class="rt-host"></div>';
      case 'image': return `${b.src ? `<img class="blk-img" src="${esc(b.src)}" alt="">` : ''}
        <div class="row"><label class="btn small"><input type="file" accept="image/*" data-upload hidden>${b.src ? 'Replace image' : 'Upload an image'}</label><div class="seg" data-seg="width"><button data-v="full" class="${b.width === 'full' ? 'on' : ''}">Full width</button><button data-v="inset" class="${b.width !== 'full' ? 'on' : ''}">With margins</button></div></div>
        <div class="blk-grid"><label class="field"><span>Description</span><input class="input" data-f="alt" value="${esc(b.alt || '')}" placeholder="What’s in the image, for people who can’t see it"></label>
        <label class="field"><span>Link (optional)</span><input class="input" data-f="link" value="${esc(b.link || '')}" placeholder="https://foreigntongues.com/…"></label></div>`;
      case 'button': return `<div class="blk-grid"><label class="field"><span>Label</span><input class="input" data-f="label" value="${esc(b.label || '')}" placeholder="Shop the collection"></label><label class="field"><span>Link</span><input class="input" data-f="url" value="${esc(b.url || '')}" placeholder="https://foreigntongues.com/…"></label></div>`;
      case 'product': return b.title ? `<div class="blk-prod">${b.image ? `<img src="${esc(b.image)}" alt="">` : ''}<div class="grow"><div class="blk-grid"><label class="field"><span>Name</span><input class="input" data-f="title" value="${esc(b.title)}"></label><label class="field"><span>Price</span><input class="input" data-f="price" value="${esc(b.price || '')}"></label></div>
          <div class="blk-grid"><label class="field"><span>Link text</span><input class="input" data-f="cta" value="${esc(b.cta || '')}" placeholder="See it"></label><div class="field"><span>&nbsp;</span><button class="btn small" data-pick>Choose another product</button></div></div></div></div>`
        : '<button class="btn" data-pick>Choose a product from the shop</button>';
      case 'divider': return '<p class="small muted">A thin line across the email.</p>';
      case 'spacer': return `<div class="row"><input type="range" min="8" max="96" step="8" data-f="size" value="${Number(b.size) || 24}" class="grow"><span class="small muted">${Number(b.size) || 24} px</span></div>`;
      default: return '';
    }
  };
  const blocksEl = () => $('#blocks', main);
  drawBlocks();

  /* ---------- motion: blocks slide to make room instead of popping ---------- */
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const EASE = 'cubic-bezier(.2, .7, .2, 1)', MS = 280;
  const tops = () => new Map($$('.blk', main).map(el => [el.dataset.id, el.getBoundingClientRect().top]));
  // grow an element open from nothing, so everything under it slides down
  const grow = el => { if (!el || still()) return; const h = el.offsetHeight, cs = getComputedStyle(el);
    el.style.overflow = 'hidden';
    el.animate([{ height: '0px', paddingTop: '0px', paddingBottom: '0px', marginTop: '0px', marginBottom: '0px', opacity: 0 },
      { height: h + 'px', paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom, marginTop: cs.marginTop, marginBottom: cs.marginBottom, opacity: 1 }],
      { duration: MS, easing: EASE }).onfinish = () => { el.style.overflow = ''; }; };
  // close an element up, so everything under it slides up; resolves when it's gone
  const shrink = el => new Promise(ok => { if (!el || still()) return ok(); const h = el.offsetHeight, cs = getComputedStyle(el);
    el.style.overflow = 'hidden';
    const a = el.animate([{ height: h + 'px', paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom, marginTop: cs.marginTop, marginBottom: cs.marginBottom, opacity: 1 },
      { height: '0px', paddingTop: '0px', paddingBottom: '0px', marginTop: '0px', marginBottom: '0px', opacity: 0 }], { duration: MS - 40, easing: EASE, fill: 'forwards' });
    a.onfinish = ok; });
  // blocks that changed place glide from where they were to where they are now
  const glide = before => { if (still()) return; $$('.blk', main).forEach(el => { const was = before.get(el.dataset.id); if (was == null) return;
    const dy = was - el.getBoundingClientRect().top; if (Math.abs(dy) > 1) el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: MS, easing: EASE }); }); };
  const moveBlock = (from, to) => { const before = tops(); [B[from], B[to]] = [B[to], B[from]]; saveBlocks(); drawBlocks(); glide(before); };
  const dropBlock = async i => { const el = $(`.blk[data-i="${i}"]`, main), gapEl = el && (el.previousElementSibling && el.previousElementSibling.classList.contains('blk-gap') ? el.previousElementSibling : el.nextElementSibling);
    await Promise.all([shrink(el), gapEl && gapEl.classList.contains('blk-gap') ? shrink(gapEl) : null]);
    B.splice(i, 1); saveBlocks(); drawBlocks(); };

  blocksEl().addEventListener('input', ev => {
    const f = ev.target.closest('[data-f]'); if (!f) return;
    const i = +ev.target.closest('.blk').dataset.i, b = B[i];
    b[f.dataset.f] = f.type === 'range' ? Number(f.value) : f.value;
    if (f.type === 'range') f.nextElementSibling.textContent = f.value + ' px';
    saveBlocks();
  });
  blocksEl().addEventListener('change', async ev => {
    const up = ev.target.closest('[data-upload]'); if (!up || !up.files[0]) return;
    const i = +ev.target.closest('.blk').dataset.i, lbl = up.closest('label');
    lbl.classList.add('busy'); lbl.lastChild.textContent = 'Uploading…';
    try { B[i].src = await uploadPicture(up.files[0], id); if (!B[i].width) B[i].width = 'inset'; saveBlocks(); drawBlocks(); }
    catch (er) { toast('Couldn’t upload the image: ' + er.message, 'error'); drawBlocks(); }
  });
  blocksEl().addEventListener('click', async ev => {
    const blk = ev.target.closest('.blk'); if (!blk) return; const i = +blk.dataset.i;
    const segBtn = ev.target.closest('[data-seg] button');
    if (segBtn) { B[i][segBtn.parentElement.dataset.seg] = segBtn.dataset.v; $$('button', segBtn.parentElement).forEach(x => x.classList.toggle('on', x === segBtn)); saveBlocks(); return; }
    if (ev.target.closest('[data-up]') && i > 0) { moveBlock(i, i - 1); return; }
    if (ev.target.closest('[data-down]') && i < B.length - 1) { moveBlock(i, i + 1); return; }
    if (ev.target.closest('[data-x]')) { const b = B[i], empty = (b.type === 'text' && !String(b.html || '').replace(/<[^>]+>/g, '').trim()) || (b.type === 'heading' && !b.text) || b.type === 'divider' || b.type === 'spacer';
      if (!empty && !await confirmBox('Remove this ' + (BLOCK_NAMES[b.type] || 'block').toLowerCase() + '?', 'Remove', true)) return;
      dropBlock(i); return; }
    if (ev.target.closest('[data-pick]')) { const p = await pickProduct(); if (!p) return; Object.assign(B[i], { title: p.title, price: p.price, image: p.image, url: p.url, cta: B[i].cta || 'See it' }); saveBlocks(); drawBlocks(); }
  });
  const addBlock = async (type, at = B.length) => {
    const b = { id: newId(), type, ...(type === 'text' ? { html: '' } : type === 'heading' ? { text: '' } : type === 'spacer' ? { size: 24 } : type === 'image' ? { width: 'inset' } : {}) };
    if (type === 'product') { const p = await pickProduct(); if (!p) return; Object.assign(b, { title: p.title, price: p.price, image: p.image, url: p.url, cta: 'See it' }); }
    B.splice(at, 0, b); saveBlocks(); drawBlocks();
    const el = $(`.blk[data-i="${at}"]`, main);
    if (el) { grow(el); const g = el.previousElementSibling && el.previousElementSibling.classList.contains('blk-gap') ? el.previousElementSibling : (at === 0 ? el.nextElementSibling : null); if (g && g.classList.contains('blk-gap')) grow(g); }
    if (el) { if (at === B.length - 1) el.scrollIntoView({ block: 'center', behavior: still() ? 'auto' : 'smooth' }); const ed = editors.get(at); if (ed) ed.focus(); else { const f = $('input[data-f]', el); if (f) f.focus(); } }
  };
  $('#addBar', main).onclick = ev => { const k = ev.target.closest('[data-add]'); if (k) addBlock(k.dataset.add); };
  // "Add here" between two blocks: a small menu of block kinds, put in at that spot
  blocksEl().addEventListener('click', ev => {
    const ins = ev.target.closest('[data-ins]'); if (!ins) return;
    ev.stopPropagation(); const at = +ins.dataset.ins, r = ins.getBoundingClientRect();
    menu(r.left - 50, r.bottom + 6, Object.entries(BLOCK_NAMES).map(([k, v]) => ({ label: v, run: () => addBlock(k, at) })));
  }, true);

  /* ---------- who, subject, preview ---------- */
  let pvT = 0, pvWidth = 'desktop';
  const drawPreview = () => { clearTimeout(pvT); pvT = setTimeout(() => {
    const first = auto || tpl ? null : audience(e).to[0] || null;
    $('#pvNote', main).textContent = (first ? `As ${M.fullName(first)} will see it.` : auto ? 'With your first name and a sample link.' : 'With your first name until you pick who it goes to.') + ` From ${sender.from_name || 'Foreign Tongues'} <${sender.from_email || 'no from address yet'}>.`;
    const f = $('#pv', main), y = f.contentWindow ? f.contentWindow.scrollY : 0;
    f.srcdoc = preview(e, first);
    f.onload = () => { try { f.contentWindow.scrollTo(0, y); f.style.height = Math.max(600, f.contentDocument.documentElement.scrollHeight) + 'px'; } catch (er) {} };
  }, 120); };
  const drawWho = () => {
    if (auto) return drawPreview();
    const seg = e.segment_id && segment(e.segment_id), forEvent = !!(seg && seg.rules && seg.rules.event && seg.rules.event.id);
    const au = audience(e), over = e.kind === 'direct' && au.to.length > DIRECT_MAX && !forEvent;
    $('#kindNote', main).textContent = e.kind === 'marketing' ? 'Goes only to people who agreed to marketing email. An unsubscribe link and your postal address are added at the bottom.' : (forEvent ? 'A note to the people on that event’s list, however many. No footer is added.' : `A personal note to up to ${DIRECT_MAX} people. No footer is added.`);
    if (!tpl) {
      $('#aud', main).innerHTML = `<strong>${au.to.length}</strong> ${au.to.length === 1 ? 'person' : 'people'} will get it.` + (au.noConsent ? ` ${au.noConsent} left out: they haven’t agreed to marketing email.` : '') + (au.noEmail ? ` ${au.noEmail} left out: no email address.` : '') + (over ? ` <span style="color:var(--red)">That’s more than ${DIRECT_MAX}; send it as Marketing.</span>` : '');
      $('#send', main).textContent = au.to.length ? `Send to ${au.to.length} ${au.to.length === 1 ? 'person' : 'people'}` : 'Send';
      $('#send', main).disabled = $('#sched', main).disabled = !au.to.length || over;
    }
    drawPreview();
  };
  drawWho();
  $$('#pvSize button', main).forEach(b => b.onclick = () => { pvWidth = b.dataset.w; $$('#pvSize button', main).forEach(x => x.classList.toggle('on', x === b)); $('#pvWrap', main).classList.toggle('phone', pvWidth === 'phone'); drawPreview(); });
  $$('#kind button', main).forEach(b => b.onclick = () => { $$('#kind button', main).forEach(x => x.classList.toggle('on', x === b)); save({ kind: b.dataset.k }); drawWho(); });
  const to = $('#to', main);
  if (to) to.onchange = async ev => { const v = ev.target.value, m = /^ev:([\w-]+):(guest|team)$/.exec(v);   // an event's guests or team: a segment for it is made (once) and used, as a direct email
    if (!m) { save({ segment_id: v || null }); drawWho(); return; }
    const evn = eventById(m[1]), name = `${m[2] === 'team' ? 'Team' : 'Guests'} of ${evn ? evn.name : 'the event'}`;
    try { const seg = state.segments.find(s => s.rules && s.rules.event && s.rules.event.id === m[1] && s.rules.event.as === m[2] && !s.rules.event.status && M.describe({ event: s.rules.event }) === M.describe(s.rules))
        || await create('segments', { name, rules: { ...M.emptyRules(), event: { id: m[1], as: m[2], status: '' } } });
      clearTimeout(t); Object.assign(e, { segment_id: seg.id, kind: 'direct' }); await update('emails', id, { segment_id: seg.id, kind: 'direct' }); composePage(main, id);
    } catch (er) { toast('Couldn’t pick that list: ' + er.message, 'error'); } };
  $('#subj', main).oninput = ev => { save({ subject: ev.target.value }); drawPreview(); };
  $('#pre', main).oninput = ev => { save({ preheader: ev.target.value }); drawPreview(); };

  /* ---------- actions ---------- */
  const del = $('#del', main);
  if (del) del.onclick = async () => { if (!await confirmBox(tpl ? 'Delete this template?' : 'Delete this draft?', 'Delete', true)) return; clearTimeout(t); try { await remove('emails', id); location.hash = '#/email'; } catch (er) { toast('Couldn’t delete: ' + er.message, 'error'); } };
  const rn = $('#rename', main);
  if (rn) rn.onclick = async () => { const v = await promptBox('Template name', { value: tName(e), yes: 'Rename' }); if (!v || !v.trim()) return; try { await update('emails', id, { stats: { ...(e.stats || {}), template_name: v.trim() } }); composePage(main, id); } catch (er) { toast('Couldn’t rename: ' + er.message, 'error'); } };
  const ready = () => {
    if (!String(e.subject || '').trim()) { toast('Add a subject first.', 'error'); return false; }
    if (!B.some(b => (b.type === 'text' && String(b.html || '').replace(/<[^>]+>/g, '').trim()) || (b.type === 'heading' && b.text) || (b.type === 'image' && b.src) || b.type === 'product')) { toast('Write something in the email first.', 'error'); return false; }
    const noPic = B.find(b => b.type === 'image' && !b.src); if (noPic) { toast('One image block has no image yet. Upload one or remove the block.', 'error'); return false; }
    const badBtn = B.find(b => b.type === 'button' && (!b.label || !/^(https?:|mailto:|\{\{)/i.test(String(b.url || '').trim()))); if (badBtn) { toast('A button needs a label and a link starting with https://.', 'error'); return false; }
    return true;
  };
  $('#test', main).onclick = async ev => { if (!ready()) return; const b = ev.currentTarget; busy(b, true, 'Sending');
    try { await flush(); const r = await api('send', { id, test: true }); toast('Test sent to ' + r.to + '.'); } catch (er) { toast(er.message, 'error'); } busy(b, false); };
  const asTpl = $('#asTpl', main);
  if (asTpl) asTpl.onclick = async () => { const v = await promptBox('Name the template', { value: e.subject || '', yes: 'Save template' }); if (!v || !v.trim()) return;
    try { await create('emails', { is_template: true, kind: e.kind, subject: e.subject, preheader: e.preheader || '', blocks: freshBlocks(B), body: e.body || '', stats: { template_name: v.trim() } }); toast('Saved as the template “' + v.trim() + '”.'); }
    catch (er) { toast('Couldn’t save the template: ' + er.message, 'error'); } };
  const sched = $('#sched', main);
  if (sched) sched.onclick = () => { if (!ready()) return;
    if (e.kind === 'marketing' && !isAdmin()) return toast('Only admins can schedule marketing email.', 'error');
    const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0);
    const local = x => { const y = new Date(x); y.setMinutes(y.getMinutes() - y.getTimezoneOffset()); return y.toISOString().slice(0, 16); };
    const m = modal(`<h2>Schedule</h2><p class="muted">FT Comms sends it at this time, within five minutes. Who gets it is fixed now; to change the list later, unschedule it.</p>
      <label class="field"><span>Send on</span><input class="input" type="datetime-local" id="when" value="${local(d)}" min="${local(new Date())}"></label>
      <div class="row end" style="margin-top:16px"><button class="btn ghost" data-no>Cancel</button><button class="btn primary" data-yes>Schedule</button></div>`);
    $('[data-no]', m.el).onclick = () => m.close();
    $('[data-yes]', m.el).onclick = async () => { const v = $('#when', m.el).value, when = v ? new Date(v) : null;
      if (!when || when < new Date(Date.now() + 60e3)) return toast('Pick a time at least a minute from now.', 'error');
      const au = audience(e);
      try { clearTimeout(t); await update('emails', id, { subject: e.subject, preheader: e.preheader || '', blocks: B, body: e.body || '', kind: e.kind, segment_id: e.segment_id, to_ids: au.to.map(p => p.id), status: 'scheduled', send_at: when.toISOString(), scheduled_by: state.me.user_id });
        m.close(); toast(`Scheduled for ${at(when)}, to ${au.to.length} ${au.to.length === 1 ? 'person' : 'people'}.`); composePage(main, id); }
      catch (er) { toast('Couldn’t schedule it: ' + er.message, 'error'); } };
  };
  const sendBtn = $('#send', main);
  if (sendBtn) sendBtn.onclick = async ev => { if (!ready()) return; const au = audience(e), b = ev.currentTarget;
    if (e.kind === 'marketing' && !isAdmin()) return toast('Only admins can send marketing email. Ask one to send it, or send a test.', 'error');
    if (!await confirmBox(`Send “${e.subject.trim()}” to ${au.to.length} ${au.to.length === 1 ? 'person' : 'people'} now? This can’t be undone.`, 'Send')) return;
    busy(b, true, 'Sending');
    try { e.to_ids = au.to.map(p => p.id); await flush(); const r = await sendNow(id); toast(`Sent to ${r.sent}.` + (r.skipped ? ` ${r.skipped} skipped.` : '')); composePage(main, id); }
    catch (er) { toast(er.message, 'error'); busy(b, false); }
  };
}
async function sendNow(id) {
  const r = await api('send', { id });
  const { data } = await sb.from('ftc_emails').select('*').eq('id', id).single(); if (data) Object.assign(emailById(id) || {}, data);
  for (const pid of r.sent_ids || []) { const p = person(pid); if (p) p.last_contact_at = new Date().toISOString(); }
  return r;
}

// images go to FT Comms' public image store; big ones are made smaller first (1200 pixels wide is plenty for email)
async function uploadPicture(file, emailId) {
  if (!/^image\//.test(file.type)) throw new Error('That isn’t an image.');
  let blob = file, type = file.type, ext = (file.name.split('.').pop() || 'jpg').toLowerCase();
  if (!/gif|svg/.test(type)) {
    const bmp = await createImageBitmap(file), scale = Math.min(1, 1200 / bmp.width);
    if (scale < 1 || file.size > 900e3) {
      const c = document.createElement('canvas'); c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      const png = type === 'image/png' && file.size < 1.5e6;
      blob = await new Promise(ok => c.toBlob(ok, png ? 'image/png' : 'image/jpeg', 0.86)); type = png ? 'image/png' : 'image/jpeg'; ext = png ? 'png' : 'jpg';
    }
  }
  const name = file.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'picture';
  const path = `email/${emailId}/${Date.now()}-${name}.${ext}`;
  const { error } = await sb.storage.from('ftc').upload(path, blob, { contentType: type, upsert: false, cacheControl: '31536000' });
  if (error) throw new Error(error.message);
  return sb.storage.from('ftc').getPublicUrl(path).data.publicUrl;
}

// a product from the shop
let products = null;
async function pickProduct() {
  return new Promise(async ok => {
    let done = false;
    const m = modal(`<h2>Choose a product</h2><input class="input" id="pq" placeholder="Search" style="margin:12px 0"><div id="plist" class="plist"><p class="muted small">Loading the shop…</p></div>`, { wide: true, onClose: () => { if (!done) ok(null); } });
    const draw = q => { const list = (products || []).filter(p => !q || p.title.toLowerCase().includes(q.toLowerCase()));
      $('#plist', m.el).innerHTML = list.length ? list.map((p, i) => `<button class="pitem" data-h="${esc(p.handle)}">${p.image ? `<img src="${esc(p.image.replace(/(\.[a-z]+)(\?|$)/i, '_200x$1$2'))}" alt="">` : '<span class="pimg"></span>'}<span><b>${esc(p.title)}</b><span class="small muted">${esc(p.price)}${p.available ? '' : ' · sold out'}</span></span></button>`).join('') : '<p class="muted small">No product matches.</p>'; };
    try { if (!products) products = (await api('products')).products; draw(''); } catch (er) { $('#plist', m.el).innerHTML = `<p class="small" style="color:var(--red)">Couldn’t load the shop: ${esc(er.message)}</p>`; }
    $('#pq', m.el).oninput = ev => draw(ev.target.value.trim()); setTimeout(() => $('#pq', m.el).focus(), 30);
    $('#plist', m.el).onclick = ev => { const b = ev.target.closest('[data-h]'); if (!b) return; done = true; ok(products.find(p => p.handle === b.dataset.h)); m.close(); };
  });
}

/* ================= scheduled and sent ================= */
function readOnly(main, e, head, side) {
  main.innerHTML = `
    <a class="backlink" href="#/email"><i data-ic="back"></i>Email</a>
    ${head}
    <div class="compose"><div class="compose-edit">${side}</div>
      <div class="compose-preview"><div class="panel"><h3>${e.status === 'sent' ? 'What was sent' : 'Preview'}</h3><div class="pv-frame"><iframe id="pv" title="Email preview"></iframe></div></div></div></div>`;
  const f = $('#pv', main); f.srcdoc = preview(e, null); f.onload = () => { try { f.style.height = Math.max(600, f.contentDocument.documentElement.scrollHeight) + 'px'; } catch (er) {} };
}
function scheduledPage(main, e) {
  readOnly(main, e, `<div class="head"><div><h1>${esc(e.subject || 'No subject')}</h1><p>${kindLabel(e)} · ${esc(toLabel(e))} · Scheduled for ${esc(at(e.send_at))}</p></div></div>`,
    `<div class="panel"><h3>Scheduled</h3><div class="stack"><p>It goes out ${esc(at(e.send_at))} to ${(e.to_ids || []).length} ${(e.to_ids || []).length === 1 ? 'person' : 'people'}.</p>
      <p class="small muted">To change the words or who gets it, unschedule it first: it goes back to being a draft.</p>
      <div class="row"><button class="btn" id="unsched">Unschedule</button><button class="btn primary" id="now">Send it now</button></div></div></div>`);
  $('#unsched', main).onclick = async () => { try { await update('emails', e.id, { status: 'draft', send_at: null }); toast('Back to a draft.'); composePage(main, e.id); } catch (er) { toast('Couldn’t unschedule: ' + er.message, 'error'); } };
  $('#now', main).onclick = async ev => { if (e.kind === 'marketing' && !isAdmin()) return toast('Only admins can send marketing email.', 'error');
    if (!await confirmBox(`Send it now to ${(e.to_ids || []).length} people instead of waiting? This can’t be undone.`, 'Send now')) return;
    const b = ev.currentTarget; busy(b, true, 'Sending');
    try { const r = await sendNow(e.id); toast(`Sent to ${r.sent}.`); composePage(main, e.id); } catch (er) { toast(er.message, 'error'); busy(b, false); } };
}
function sentPage(main, e) {
  const st = e.stats || {};
  readOnly(main, e, `<div class="head"><div><h1>${esc(e.subject || 'No subject')}</h1><p>${kindLabel(e)} · ${esc(toLabel(e))} · ${e.status === 'sending' ? 'Sending now' : 'Sent ' + esc(M.when(e.sent_at))}${st.scheduled ? ' (scheduled)' : ''}</p></div>
      <div class="row"><button class="btn" id="asTpl">Save as template</button><button class="btn" id="copy">Use as a new draft</button></div></div>`,
    `<div class="panel"><h3>Result</h3><div class="stack"><div><span class="chip green">Sent to ${st.sent || 0}</span>${st.skipped ? ` <span class="chip grey">${st.skipped} skipped</span>` : ''}</div>
      ${st.error ? `<p class="small" style="color:var(--red)">${esc(st.error)}</p>` : ''}
      <p class="small muted">Each person who got it has it on their timeline. Opens and clicks aren’t tracked.</p></div></div>`);
  $('#copy', main).onclick = async () => { try { const n = await create('emails', { kind: e.kind, subject: e.subject, preheader: e.preheader || '', blocks: freshBlocks(blocksOf(e)), body: e.body || '', segment_id: e.segment_id, to_ids: e.segment_id ? [] : e.to_ids }); location.hash = '#/email/' + n.id; } catch (er) { toast('Couldn’t copy it: ' + er.message, 'error'); } };
  $('#asTpl', main).onclick = async () => { const v = await promptBox('Name the template', { value: e.subject || '', yes: 'Save template' }); if (!v || !v.trim()) return;
    try { await create('emails', { is_template: true, kind: e.kind, subject: e.subject, preheader: e.preheader || '', blocks: freshBlocks(blocksOf(e)), body: e.body || '', stats: { template_name: v.trim() } }); toast('Saved as the template “' + v.trim() + '”.'); }
    catch (er) { toast('Couldn’t save the template: ' + er.message, 'error'); } };
}
