// Mending Nights: everyone on the guest list (the sign-up form on foreigntongues.com/pages/mending-nights) and what
// they told us. Read from the people already loaded, so it's always current:
//   tags  "mending nights guest list", "mend: <theme>", "night: <day>", "via: <source>"
//   ext.mending_nights  { signed_up_at, neighborhood, themes, nights, source, utm: { source, campaign (the event's part of the link) } }
// Clicking a bar narrows the guest list to the people it counts; "Save as segment" keeps that as a segment to email.
import { state, create, update, remove, listPerson } from './db.js';
import { $, esc, toast, confirmBox } from './ui.js';
import * as M from './model.js';

const LIST_TAG = 'mending nights guest list';
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const DAY_NAMES = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const mn = p => (p.ext && p.ext.mending_nights) || {};
const joined = p => mn(p).signed_up_at || p.created_at;
const eventOf = p => (mn(p).utm && mn(p).utm.campaign) || '';   // the event whose link they used
const hoodKey = s => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');

let filter = null;   // { kind: 'tag' | 'hood' | 'event' | 'nosource', value, label }
const picked = new Set();   // ids ticked in the guest list (to take off the list, or delete)

// The guest-list tags a sign-up adds. Taking someone off the list removes these and ext.mending_nights; the person,
// their other tags and their timeline stay.
const listTags = p => (p.tags || []).filter(t => t === LIST_TAG || /^(mend|night|via): /.test(t));
async function takeOff(p) {
  const tags = listTags(p); if (tags.length) await listPerson(p.id, 'tags', [], tags);
  if (p.ext && p.ext.mending_nights) { const { mending_nights, ...ext } = p.ext; await update('people', p.id, { ext }); }
}

export function mendingPage(main) {
  const guests = state.people.filter(p => (p.tags || []).includes(LIST_TAG)).sort((a, b) => String(joined(b)).localeCompare(String(joined(a))));
  const active = guests.filter(p => !p.unsubscribed_at);
  const weekAgo = Date.now() - 7 * 864e5;
  const thisWeek = guests.filter(p => new Date(joined(p)) > weekAgo).length;
  const answered = guests.filter(p => (p.tags || []).some(t => t.startsWith('night: ')) || mn(p).neighborhood).length;

  // counts by tag prefix
  const tally = prefix => { const m = new Map();
    for (const p of guests) for (const t of p.tags || []) if (t.startsWith(prefix)) m.set(t, (m.get(t) || 0) + 1);
    return m; };
  const themes = [...tally('mend: ')].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const nightMap = tally('night: ');
  const nights = DAYS.map(d => ['night: ' + d, nightMap.get('night: ' + d) || 0]);
  const sources = [...tally('via: ')].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const noSource = guests.filter(p => !(p.tags || []).some(t => t.startsWith('via: '))).length;
  const events = new Map(); for (const p of guests) { const e = eventOf(p); if (e) events.set(e, (events.get(e) || 0) + 1); }
  const eventRows = [...events].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([e, n]) => [e, n, e]);
  const hoods = new Map();
  for (const p of guests) { const h = mn(p).neighborhood; if (!h) continue; const k = hoodKey(h);
    const cur = hoods.get(k) || { label: String(h).trim(), n: 0 }; cur.n++; hoods.set(k, cur); }
  const hoodList = [...hoods].sort((a, b) => b[1].n - a[1].n || a[1].label.localeCompare(b[1].label));

  const isOn = (kind, value) => filter && filter.kind === kind && filter.value === value;
  const bars = (rows, max, label, kind = 'tag') => rows.map(([value, n, text]) => `
    <button class="mn-bar${isOn(kind, value) ? ' on' : ''}" data-kind="${kind}" data-value="${esc(value)}" data-label="${esc(text || label(value))}" ${n ? '' : 'disabled'}>
      <span class="mn-bar-label">${esc(text || label(value))}</span>
      <span class="mn-bar-track"><span class="mn-bar-fill" style="width:${max ? Math.round((n / max) * 100) : 0}%"></span></span>
      <span class="mn-bar-n">${n}</span>
    </button>`).join('');
  const maxOf = rows => Math.max(1, ...rows.map(r => r[1]));
  const panel = (title, note, body) => `<div class="panel mn-panel"><h3>${title}</h3>${note ? `<p class="small muted">${note}</p>` : ''}<div class="mn-bars">${body}</div></div>`;

  const sourceRows = [...sources.map(([t, n]) => [t, n]), ...(noSource ? [['', noSource, 'Direct or untagged link']] : [])];
  const hoodRows = hoodList.map(([k, v]) => [k, v.n, v.label]);

  // the guest list, narrowed by the picked bar
  const shown = !filter ? guests : guests.filter(p =>
    filter.kind === 'tag' ? (p.tags || []).includes(filter.value)
    : filter.kind === 'hood' ? hoodKey(mn(p).neighborhood) === filter.value
    : filter.kind === 'event' ? eventOf(p) === filter.value
    : filter.kind === 'nosource' ? !(p.tags || []).some(t => t.startsWith('via: ')) : true);
  const tagsOf = (p, prefix) => (p.tags || []).filter(t => t.startsWith(prefix)).map(t => t.slice(prefix.length));
  for (const id of [...picked]) if (!shown.some(p => p.id === id)) picked.delete(id);
  const n = picked.size, who = n === 1 ? '1 person' : n + ' people';

  main.innerHTML = `
    <div class="head"><div><h1>Mending <em>Nights</em></h1><p>The guest list from foreigntongues.com and what people told us when they signed up.</p></div>
      <div class="row"><a class="btn" href="https://foreigntongues.com/pages/mending-nights" target="_blank" rel="noopener">Open the page</a></div></div>

    <div class="mn-stats">
      <div class="mn-stat"><b>${guests.length}</b><span>on the guest list</span></div>
      <div class="mn-stat"><b>${thisWeek}</b><span>joined in the last 7 days</span></div>
      <div class="mn-stat"><b>${answered}</b><span>answered the two questions</span></div>
      <div class="mn-stat"><b>${guests.length - active.length}</b><span>unsubscribed</span></div>
    </div>

    ${guests.length ? `
    <div class="mn-grid">
      ${panel('What they’d love to mend', 'From the boxes on the sign-up form. People can tick several.', themes.length ? bars(themes, maxOf(themes), t => cap(t.slice(6))) : '<p class="small muted">Nobody has ticked a box yet.</p>')}
      ${panel('Best night', 'From the thank-you page.', bars(nights, maxOf(nights), t => DAY_NAMES[t.slice(7)] || t))}
      ${panel('Where they came from', 'From the tagged link they used.', sourceRows.length ? sourceRows.map(r => bars([r], maxOf(sourceRows), t => cap(t.slice(5)), r[0] ? 'tag' : 'nosource')).join('') : '')}
      ${panel('Which event’s link', 'The event name in the link, from Share links in FT Events.', eventRows.length ? bars(eventRows, maxOf(eventRows), x => x, 'event') : '<p class="small muted">Nobody has signed up from an event’s link yet.</p>')}
      ${panel('Neighborhoods', 'As people typed them on the thank-you page.', hoodRows.length ? bars(hoodRows, maxOf(hoodRows), x => x, 'hood') : '<p class="small muted">No neighborhoods yet.</p>')}
    </div>

    <div class="panel">
      <div class="row between mn-list-head">
        <h3>${filter ? esc(filter.label) : 'Everyone on the guest list'} <span class="count">${n ? `${n} selected of ${shown.length}` : shown.length}</span></h3>
        <div class="row">${n ? `<button class="btn small" id="mnOff" title="Removes the guest-list tags and answers. The person and their timeline stay in FT Comms.">Take off the guest list</button><button class="btn small danger" id="mnDel" title="Deletes the person and their whole timeline from FT Comms.">Delete</button><button class="btn small ghost" id="mnNone">Clear</button>` : ''}${filter ? `<button class="btn small ghost" id="mnClear">Show everyone</button>${filter.kind === 'tag' ? '<button class="btn small" id="mnSeg">Save as segment</button>' : ''}` : ''}</div>
      </div>
      <table class="table ptable"><thead><tr><th class="sel"><input type="checkbox" id="mnAll" aria-label="Select everyone shown" ${shown.length && shown.every(p => picked.has(p.id)) ? 'checked' : ''}></th><th>Name</th><th>Email</th><th class="opt">Would love to mend</th><th class="opt">Nights</th><th class="opt">Neighborhood</th><th class="opt">Came from</th><th class="opt">Joined</th></tr></thead>
      <tbody>${shown.map(p => `<tr data-id="${p.id}">
        <td class="sel"><input type="checkbox" data-pick ${picked.has(p.id) ? 'checked' : ''} aria-label="Select ${esc(M.fullName(p))}"></td>
        <td class="name">${esc(M.fullName(p))}${p.unsubscribed_at ? ' <span class="chip grey">Unsubscribed</span>' : ''}</td>
        <td>${esc((p.emails || [])[0] || '')}</td>
        <td class="opt">${esc(tagsOf(p, 'mend: ').join(', '))}</td>
        <td class="opt">${esc(tagsOf(p, 'night: ').map(cap).join(', '))}</td>
        <td class="opt">${esc(mn(p).neighborhood || '')}</td>
        <td class="opt">${esc([tagsOf(p, 'via: ').join(', '), eventOf(p)].filter(Boolean).join(' · '))}</td>
        <td class="opt when">${esc(M.when(joined(p)))}</td></tr>`).join('')}</tbody></table>
    </div>` : `<div class="empty">Nobody is on the guest list yet. Sign-ups from the Mending Nights page show up here as they come in.</div>`}`;

  main.onclick = async e => {
    const bar = e.target.closest('.mn-bar');
    if (bar) {
      const next = { kind: bar.dataset.kind, value: bar.dataset.value, label: bar.dataset.label };
      filter = filter && filter.kind === next.kind && filter.value === next.value ? null : next;
      mendingPage(main); return;
    }
    if (e.target.closest('#mnClear')) { filter = null; mendingPage(main); return; }
    if (e.target.closest('#mnAll')) { const on = e.target.checked; for (const p of shown) on ? picked.add(p.id) : picked.delete(p.id); mendingPage(main); return; }
    if (e.target.closest('#mnNone')) { picked.clear(); mendingPage(main); return; }
    if (e.target.closest('#mnOff')) {
      if (!await confirmBox(`Take ${who} off the guest list? They stay in FT Comms with their other tags and timeline.`, 'Take off')) return;
      let failed = 0; for (const id of [...picked]) { const p = state.people.find(x => x.id === id); try { if (p) await takeOff(p); picked.delete(id); } catch (er) { failed++; } }
      toast(failed ? `Couldn’t take ${failed} off the list. Try again.` : 'Taken off the guest list.', failed ? 'error' : ''); mendingPage(main); return;
    }
    if (e.target.closest('#mnDel')) {
      if (!await confirmBox(`Delete ${who} and their whole timeline from FT Comms? This can’t be undone.`, 'Delete', true)) return;
      let failed = 0; for (const id of [...picked]) { try { await remove('people', id); picked.delete(id); } catch (er) { failed++; } }
      toast(failed ? `Couldn’t delete ${failed}. Try again.` : 'Deleted.', failed ? 'error' : ''); mendingPage(main); return;
    }
    const tick = e.target.closest('td.sel');
    if (tick) { const tr = tick.closest('tr[data-id]'), box = tick.querySelector('[data-pick]'); if (!tr) return;
      const on = e.target === box ? box.checked : !picked.has(tr.dataset.id); on ? picked.add(tr.dataset.id) : picked.delete(tr.dataset.id); mendingPage(main); return; }
    if (e.target.closest('#mnSeg') && filter) {
      try {
        const s = await create('segments', { name: 'Mending Nights: ' + filter.label, rules: { ...M.emptyRules(), all: [LIST_TAG, filter.value] } });
        toast('Saved as a segment.'); location.hash = '#/segments/' + s.id;
      } catch (er) { toast('Couldn’t save the segment: ' + er.message, 'error'); }
      return;
    }
    const row = e.target.closest('tr[data-id]');
    if (row) location.hash = '#/p/' + row.dataset.id;
  };
}
