// Two people on the same page: what's on screen follows what others save, and a field you are typing in isn't
// overwritten under you. If someone else saved the same field while you were typing, you're asked before yours
// replaces theirs.
import { $$, confirmBox } from './ui.js';

// the open page's listener for other people's changes: (table, event, row) => void. Each page sets its own; changing
// page clears it.
let hook = null;
export const setLive = fn => { hook = fn; };
export const liveChange = (table, ev, row) => { try { hook && hook(table, ev, row); } catch (e) { console.warn('live', e); } };

export const labelOf = el => { const s = el.closest('.field'); const t = s && s.querySelector(':scope > span'); return t ? t.textContent.trim() : 'this field'; };
const typing = el => document.activeElement === el || (el.contains && el.contains(document.activeElement));
const short = v => { v = String(v || '').replace(/\s+/g, ' ').trim(); return v ? `“${v.length > 60 ? v.slice(0, 60) + '…' : v}”` : 'empty'; };

// before saving a field: true when it's fine to save (nobody else changed it, or you chose to replace their version)
export async function okToReplace(label, base, remote, mine) {
  if (remote === base || remote === mine) return true;
  return confirmBox(`Someone else changed ${label.toLowerCase()} to ${short(remote)} while you were editing it. Replace it with yours?`, 'Use mine');
}

/* the [data-f] fields of a page, kept in step with the row:
   row()        gives the row as it is now (other people's saves included)
   save(f, v)   saves one field; gives false when it didn't
   show(f, row) the field's value as text on screen (default: as it is) */
export function liveForm(root, { row, save, show = (f, r) => r[f] == null ? '' : String(r[f]) }) {
  const els = $$('[data-f]', root), base = {};
  for (const el of els) base[el.dataset.f] = show(el.dataset.f, row());
  for (const el of els) el.onchange = async () => {
    const f = el.dataset.f, mine = el.value.trim(), remote = show(f, row());
    if (!await okToReplace(labelOf(el), base[f], remote, mine)) { el.value = remote; base[f] = remote; return; }
    const ok = await save(f, mine, el);
    if (ok !== false) base[f] = show(f, row());
  };
  return {
    refresh() { const r = row(); for (const el of els) { const f = el.dataset.f, v = show(f, r); if (typing(el)) continue; if (el.value !== v) el.value = v; base[f] = v; } },
  };
}
export const isTyping = typing;
