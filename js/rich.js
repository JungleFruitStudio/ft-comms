// Formatted notes for the timeline: a small editor (bold, italic, underline, strikethrough, bulleted and numbered
// lists, links) and the safe way to show what it wrote. A formatted entry keeps HTML in `body` and has meta.rich = true;
// older entries are plain text and are shown as they were.
import { esc, promptBox } from './ui.js';

const svg = body => `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const TOOLS = [
  ['bold', '<b>B</b>', 'Bold (⌘B)'], ['italic', '<i style="font-family:Georgia,serif">I</i>', 'Italic (⌘I)'], ['underline', '<u>U</u>', 'Underline (⌘U)'], ['strikeThrough', '<s>S</s>', 'Strikethrough'], '|',
  ['insertUnorderedList', svg('<circle cx="3" cy="4.5" r=".9" fill="currentColor"/><circle cx="3" cy="11.5" r=".9" fill="currentColor"/><path d="M6.5 4.5h7M6.5 11.5h7"/>'), 'Bulleted list (type “- ” at the start of a line)'],
  ['insertOrderedList', svg('<path d="M2.5 3.2l1-.7v4M2.3 9.6c.3-.6 1.9-.7 1.9.3 0 .8-1.9 1.6-1.9 2.6h2M6.5 4.5h7M6.5 11.5h7"/>'), 'Numbered list (type “1. ” at the start of a line)'],
  ['indent', svg('<path d="M6.5 4h7M6.5 8h7M6.5 12h7M2.5 6l2 2-2 2"/>'), 'Indent (Tab)'], ['outdent', svg('<path d="M6.5 4h7M6.5 8h7M6.5 12h7M4.5 6l-2 2 2 2"/>'), 'Outdent (Shift-Tab)'], '|',
  ['link', svg('<path d="M7 9a2.5 2.5 0 0 0 3.5 0l2.2-2.2a2.5 2.5 0 0 0-3.5-3.5L8.5 4M9 7a2.5 2.5 0 0 0-3.5 0L3.3 9.2a2.5 2.5 0 0 0 3.5 3.5l.7-.7"/>'), 'Link (⌘K)'],
  ['removeFormat', svg('<path d="M4 3.5h8M8 3.5l-2 9M3 13.5l10-10" />'), 'Clear formatting'],
];

/* keep only harmless formatting: everything else is unwrapped (its text stays) or dropped */
const KEEP = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'DEL', 'UL', 'OL', 'LI', 'BR', 'P', 'DIV', 'A', 'BLOCKQUOTE']);
const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'META', 'LINK', 'TITLE', 'HEAD', 'SVG', 'MATH', 'TEMPLATE', 'IMG', 'VIDEO', 'AUDIO', 'FORM', 'INPUT', 'BUTTON', 'SELECT', 'TEXTAREA']);
export function clean(html) {
  const t = document.createElement('template'); t.innerHTML = String(html || '');
  const walk = node => {
    for (const n of [...node.childNodes]) {
      if (n.nodeType === 8) { n.remove(); continue; }
      if (n.nodeType !== 1) continue;
      if (DROP.has(n.tagName)) { n.remove(); continue; }
      walk(n);
      if (!KEEP.has(n.tagName)) { n.replaceWith(...n.childNodes); continue; }
      const href = n.tagName === 'A' ? n.getAttribute('href') || '' : '';
      for (const a of [...n.attributes]) n.removeAttribute(a.name);
      if (n.tagName === 'A') { if (/^(https?:|mailto:|tel:)/i.test(href.trim())) { n.setAttribute('href', href.trim()); n.setAttribute('target', '_blank'); n.setAttribute('rel', 'noopener'); } else n.replaceWith(...n.childNodes); }
    }
  };
  walk(t.content);
  return t.innerHTML.replace(/^(\s|<br>|<div><br><\/div>|<p><br><\/p>)+|(\s|<br>|<div><br><\/div>|<p><br><\/p>)+$/g, '');
}
// the plain text of some HTML, line by line (for the entry's one-line summary)
export function textOf(html) {
  const d = document.createElement('div'); d.innerHTML = clean(html);
  d.querySelectorAll('li').forEach(li => li.prepend('• ')); d.querySelectorAll('br').forEach(b => b.replaceWith('\n'));
  d.querySelectorAll('p, div, li, ul, ol, blockquote').forEach(b => b.append('\n'));
  return d.textContent.replace(/\n{2,}/g, '\n').trim();
}
// an entry's text as HTML for the page
export const asHtml = r => r.meta && r.meta.rich ? clean(r.body) : esc(r.body || '').replace(/\n/g, '<br>');
// an entry's body as shown in a timeline (formatted or plain); '' when it has none
export function entryBody(r, fallback = '') {
  if (r.meta && r.meta.rich) return r.body ? `<div class="tl-body rich">${clean(r.body)}</div>` : '';
  const b = r.body || fallback; return b ? `<div class="tl-body">${esc(b)}</div>` : '';
}

/* the editor: put it in `el`, starting with `html`. Gives { html(), text(), focus() }. */
export function richEditor(el, html = '', placeholder = '') {
  el.innerHTML = `<div class="rt-bar" role="toolbar">${TOOLS.map(t => t === '|' ? '<span class="rt-sep"></span>' : `<button type="button" data-cmd="${t[0]}" title="${esc(t[2])}" aria-label="${esc(t[2])}">${t[1]}</button>`).join('')}</div>
    <div class="rt-area input" contenteditable="true" role="textbox" aria-multiline="true" data-ph="${esc(placeholder)}"></div>`;
  const area = el.querySelector('.rt-area'), bar = el.querySelector('.rt-bar');
  area.innerHTML = clean(html);
  try { document.execCommand('defaultParagraphSeparator', false, 'div'); } catch (e) {}
  const run = (cmd, val) => { area.focus(); document.execCommand(cmd, false, val); mark(); };
  const link = async () => {
    const sel = getSelection(), inside = sel.anchorNode && sel.anchorNode.parentElement && sel.anchorNode.parentElement.closest('a');
    if (inside && area.contains(inside)) { const r = document.createRange(); r.selectNodeContents(inside); sel.removeAllRanges(); sel.addRange(r); }
    const saved = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    let url = await promptBox('Link to (leave it empty to remove the link)', { value: inside ? inside.getAttribute('href') : 'https://', yes: 'Link' });
    if (url === null) return; url = url.trim();
    if (saved) { sel.removeAllRanges(); sel.addRange(saved); }
    if (!url || url === 'https://') return run('unlink');
    if (!/^(https?:|mailto:|tel:)/i.test(url)) url = (/@/.test(url) && !/\//.test(url) ? 'mailto:' : 'https://') + url;
    if (saved && saved.collapsed) run('insertHTML', `<a href="${esc(url)}">${esc(url.replace(/^mailto:|^https?:\/\//, ''))}</a>&nbsp;`); else run('createLink', url);
  };
  // which buttons are on where the cursor is
  const mark = () => bar.querySelectorAll('[data-cmd]').forEach(b => { let on = false; try { on = ['bold', 'italic', 'underline', 'strikeThrough', 'insertUnorderedList', 'insertOrderedList'].includes(b.dataset.cmd) && document.queryCommandState(b.dataset.cmd); } catch (e) {} b.classList.toggle('on', on); });
  bar.addEventListener('mousedown', e => e.preventDefault());   // (keep the selection in the text)
  bar.onclick = e => { const b = e.target.closest('[data-cmd]'); if (!b) return; b.dataset.cmd === 'link' ? link() : run(b.dataset.cmd); };
  document.addEventListener('selectionchange', () => { if (area.isConnected && area.contains(getSelection().anchorNode)) mark(); });
  area.addEventListener('keydown', e => {
    const k = e.key.toLowerCase(), mod = e.metaKey || e.ctrlKey;
    if (mod && k === 'k') { e.preventDefault(); link(); return; }
    if (mod && e.shiftKey && (k === '8' || k === '7')) { e.preventDefault(); run(k === '8' ? 'insertUnorderedList' : 'insertOrderedList'); return; }
    if (e.key === 'Tab') { const inList = getSelection().anchorNode && getSelection().anchorNode.parentElement && getSelection().anchorNode.parentElement.closest('li');
      if (inList) { e.preventDefault(); run(e.shiftKey ? 'outdent' : 'indent'); } return; }
    if (e.key === ' ') {   // "- " or "* " starts a bulleted list, "1. " a numbered one
      const sel = getSelection(); if (!sel.rangeCount || !sel.isCollapsed) return;
      const n = sel.anchorNode; if (!n || n.nodeType !== 3 || (n.parentElement && n.parentElement.closest('li'))) return;
      const before = n.textContent.slice(0, sel.anchorOffset);
      const atStart = !n.previousSibling || n.previousSibling.nodeName === 'BR';
      if (!atStart) return;
      const kind = /^[-*•]$/.test(before) ? 'insertUnorderedList' : /^1[.)]$/.test(before) ? 'insertOrderedList' : '';
      if (!kind) return;
      e.preventDefault();
      const r = document.createRange(); r.setStart(n, 0); r.setEnd(n, sel.anchorOffset); sel.removeAllRanges(); sel.addRange(r);
      document.execCommand('delete'); run(kind);
    }
  });
  area.addEventListener('paste', e => {   // paste keeps bold, lists and links, and nothing else
    const d = e.clipboardData; if (!d) return; e.preventDefault();
    const h = d.getData('text/html');
    if (h) document.execCommand('insertHTML', false, clean(h));
    else document.execCommand('insertHTML', false, esc(d.getData('text/plain')).replace(/\r?\n/g, '<br>'));
  });
  area.addEventListener('click', e => { const a = e.target.closest('a'); if (a && (e.metaKey || e.ctrlKey)) window.open(a.href, '_blank', 'noopener'); });
  return { html: () => clean(area.innerHTML), text: () => textOf(area.innerHTML), focus: () => { area.focus(); const r = document.createRange(); r.selectNodeContents(area); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }, area };
}
