// Home: who to get back to. Everyone whose follow-up date is this week (Monday to Sunday) or has already passed,
// then the week after, so nothing comes as a surprise.
import { state, org, update, create } from './db.js';
import { $, $$, esc, toast } from './ui.js';
import * as M from './model.js';

// a day as YYYY-MM-DD in this computer's time zone (follow-up dates are plain days)
export const dayStr = d => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const pretty = s => new Date(s + 'T12:00').toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });

export function weekBounds() {
  const now = new Date(), today = dayStr(now), mon = addDays(now, -((now.getDay() + 6) % 7));
  return { today, sunday: dayStr(addDays(mon, 6)), nextSunday: dayStr(addDays(mon, 13)) };
}
// how many people need getting back to this week (shown beside Home in the sidebar)
export function dueCount() { const { sunday } = weekBounds(); return state.people.filter(p => p.follow_up && p.follow_up <= sunday).length; }

export function homePage(main) {
  const { today, sunday, nextSunday } = weekBounds();
  const withDate = state.people.filter(p => p.follow_up).sort((a, b) => a.follow_up.localeCompare(b.follow_up) || M.fullName(a).localeCompare(M.fullName(b)));
  const groups = [
    ['Overdue', withDate.filter(p => p.follow_up < today), 'late'],
    ['Today', withDate.filter(p => p.follow_up === today), 'now'],
    ['Later this week', withDate.filter(p => p.follow_up > today && p.follow_up <= sunday), ''],
    ['Next week', withDate.filter(p => p.follow_up > sunday && p.follow_up <= nextSunday), 'soon'],
  ];
  const due = groups.slice(0, 3).reduce((n, g) => n + g[1].length, 0);
  const hello = new Date().getHours() < 12 ? 'Good morning' : new Date().getHours() < 18 ? 'Good afternoon' : 'Good evening';
  const name = ((state.me && state.me.name) || '').split(' ')[0];
  const row = (p, cls) => { const o = org(p.org_id), note = (p.notes || '').split('\n')[0];
    const when = p.follow_up === today ? 'Today' : cls === 'late' ? `${pretty(p.follow_up)} · ${Math.round((new Date(today) - new Date(p.follow_up)) / 864e5)} days late` : pretty(p.follow_up);
    return `<div class="fu-row ${cls}" data-id="${p.id}">
      <div class="fu-who"><a href="#/p/${p.id}" class="fu-name">${esc(M.fullName(p))}</a><div class="small muted">${esc([p.title, o && o.name].filter(Boolean).join(' · '))}</div>${note ? `<div class="small fu-note">${esc(note.slice(0, 140))}</div>` : ''}</div>
      <div class="fu-when"><span class="chip ${cls === 'late' ? 'red' : cls === 'now' ? 'amber' : 'grey'}">${esc(when)}</span><div class="small muted">Last contact: ${esc(M.ago(p.last_contact_at).toLowerCase())}</div></div>
      <div class="fu-acts">${(p.emails || [])[0] ? `<a class="btn small" href="#/p/${p.id}" data-mail>Email</a>` : ''}<button class="btn small" data-later="7" title="Move the follow-up to a week from today">In a week</button><button class="btn small primary" data-done title="Clear the follow-up date">Done</button></div>
    </div>`; };
  main.innerHTML = `
    <div class="head"><div><h1>${esc(hello)}${name ? ', ' + esc(name) : ''}</h1><p>${due ? `${due} ${due === 1 ? 'person' : 'people'} to get back to this week.` : 'Nobody to get back to this week.'}</p></div>
      <div class="row"><a class="btn" href="#/people">All people</a></div></div>
    ${groups.map(([title, list, cls]) => list.length ? `<div class="panel fu-group"><h3>${title} <span class="count">${list.length}</span></h3>${list.map(p => row(p, cls)).join('')}</div>` : '').join('')}
    ${!withDate.some(p => p.follow_up <= nextSunday) ? `<div class="empty">No follow-ups coming up. Set a “Follow up on” date on a person’s page, or when you add someone, and they’ll show up here in the week it’s due.</div>` : ''}`;
  main.onclick = async e => {
    const r = e.target.closest('.fu-row'); if (!r) return; const id = r.dataset.id;
    const later = e.target.closest('[data-later]'), done = e.target.closest('[data-done]');
    if (e.target.closest('[data-mail]')) { e.preventDefault(); try { const em = await create('emails', { kind: 'direct', to_ids: [id] }); location.hash = '#/email/' + em.id; } catch (er) { toast('Couldn’t start the email: ' + er.message, 'error'); } return; }
    if (!later && !done) return;
    e.preventDefault();
    try { await update('people', id, { follow_up: done ? null : dayStr(addDays(new Date(), +later.dataset.later)) }); toast(done ? 'Done. Follow-up cleared.' : 'Moved to a week from today.'); homePage(main); refreshCount(); }
    catch (er) { toast('Couldn’t save: ' + er.message, 'error'); }
  };
}
export function refreshCount() { const n = dueCount(), el = $('#homeCount'); if (el) { el.textContent = n || ''; el.hidden = !n; } }
