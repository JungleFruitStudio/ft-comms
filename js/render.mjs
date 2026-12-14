// One email layout for FT Comms, used by the composer's preview (browser) and by every send (api/, through import()).
// An email is a list of blocks:
//   heading  {text, size: 'large' | 'small'}
//   text     {html}            formatting from the editor (already cleaned there: p, b, i, u, s, lists, links, br)
//   image    {src, alt, link, width: 'full' | 'inset'}
//   button   {label, url}
//   divider  {}
//   spacer   {size: 16..64}
//   product  {title, price, image, url, cta}
// Merge fields in text, headings, buttons and links: {{first_name}}, {{name}}, plus any the caller passes
// (the Mending Nights confirmation passes {{answers_link}}).
// Built the way email needs it: tables, inline styles, 600 pixels wide, and a plain-text copy for mail apps that want one.

export const BRAND = {
  site: 'https://foreigntongues.com',
  logo: 'https://ft-comms.vercel.app/img/logo.png',
  page: '#f3efe6', card: '#fbf8f2', ink: '#121212', muted: '#6e695e', line: '#e4ded1', gold: '#8a7426', panel: '#efeadf',
  serif: "'Libre Caslon Text', Georgia, 'Times New Roman', serif",
  mono: "'Space Mono', 'Courier New', monospace",
};

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ESC[c]);
const fullName = p => [p && p.first_name, p && p.last_name].filter(Boolean).join(' ').trim();

// the values merge fields take for one person
export function fieldsFor(p, extra = {}) {
  return { first_name: (p && p.first_name) || 'there', name: fullName(p) || 'there', ...extra };
}
// {{field}} in plain text (escaped for HTML when asked)
export function fill(text, fields, html = false) {
  return String(text == null ? '' : text).replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (m, k) => {
    const v = fields && Object.prototype.hasOwnProperty.call(fields, k.toLowerCase()) ? fields[k.toLowerCase()] : m;
    return html ? esc(v) : String(v);
  });
}
const safeUrl = u => { u = String(u || '').trim(); return /^(https?:|mailto:|tel:)/i.test(u) ? u : ''; };

// the editor's formatting, with email styles put on each tag
function styleText(html, fields) {
  const s = `font-family:${BRAND.serif};font-size:17px;line-height:1.6;color:${BRAND.ink}`;
  return fill(String(html || ''), fields, true)
    .replace(/<p>/g, `<p style="margin:0 0 16px;${s}">`)
    .replace(/<div>/g, `<div style="margin:0 0 16px;${s}">`)
    .replace(/<(ul|ol)>/g, `<$1 style="margin:0 0 16px;padding-left:22px;${s}">`)
    .replace(/<li>/g, '<li style="margin:0 0 6px">')
    .replace(/<blockquote>/g, `<blockquote style="margin:0 0 16px;padding-left:16px;border-left:2px solid ${BRAND.gold};font-style:italic;${s}">`)
    .replace(/<a ([^>]*?)href="([^"]*)"([^>]*)>/g, (m, a, href, b) => { const u = safeUrl(href.replace(/&amp;/g, '&'));
      return u ? `<a href="${esc(u)}" style="color:${BRAND.ink};text-decoration:underline">` : '<a>'; });
}

const row = (inner, pad = '0 40px') => `<tr><td style="padding:${pad}">${inner}</td></tr>`;

function blockHtml(b, fields) {
  switch (b.type) {
    case 'heading': {
      const big = b.size !== 'small';
      return row(`<h${big ? 1 : 2} style="margin:0 0 ${big ? 20 : 14}px;font-family:${BRAND.serif};font-weight:400;font-size:${big ? 34 : 24}px;line-height:1.15;color:${BRAND.ink}">${fill(b.text, fields, true)}</h${big ? 1 : 2}>`);
    }
    case 'text': return row(styleText(b.html, fields));
    case 'image': {
      if (!b.src) return '';
      const full = b.width === 'full', w = full ? 600 : 520;
      let img = `<img src="${esc(b.src)}" width="${w}" alt="${esc(b.alt || '')}" style="display:block;width:100%;max-width:${w}px;height:auto;border:0">`;
      const link = safeUrl(fill(b.link, fields));
      if (link) img = `<a href="${esc(link)}">${img}</a>`;
      return row(`<div style="margin:0 0 24px">${img}</div>`, full ? '0' : '0 40px');
    }
    case 'button': {
      const url = safeUrl(fill(b.url, fields));
      if (!b.label || !url) return '';
      return row(`<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:4px 0 28px"><tr><td style="background:${BRAND.ink}">
        <a href="${esc(url)}" style="display:inline-block;padding:14px 28px;font-family:${BRAND.serif};font-size:17px;color:#fbf8f2;text-decoration:none">${fill(b.label, fields, true)}</a></td></tr></table>`);
    }
    case 'divider': return row(`<div style="border-top:1px solid ${BRAND.line};margin:8px 0 28px;font-size:0;line-height:0">&nbsp;</div>`);
    case 'spacer': { const h = Math.max(8, Math.min(96, Number(b.size) || 24)); return row(`<div style="height:${h}px;font-size:0;line-height:0">&nbsp;</div>`); }
    case 'product': {
      const url = safeUrl(b.url);
      const img = b.image ? `<img src="${esc(b.image)}" width="220" alt="${esc(b.title || '')}" style="display:block;width:220px;max-width:100%;height:auto;border:0">` : '';
      return row(`<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 28px;background:${BRAND.panel}"><tr>
        ${img ? `<td width="220" valign="top" style="padding:0">${url ? `<a href="${esc(url)}">${img}</a>` : img}</td>` : ''}
        <td valign="middle" style="padding:20px 24px">
          <div style="font-family:${BRAND.serif};font-size:22px;line-height:1.2;color:${BRAND.ink};margin:0 0 6px">${esc(b.title || '')}</div>
          ${b.price ? `<div style="font-family:${BRAND.serif};font-size:16px;color:${BRAND.muted};margin:0 0 16px">${esc(b.price)}</div>` : ''}
          ${url ? `<a href="${esc(url)}" style="font-family:${BRAND.serif};font-size:16px;color:${BRAND.ink};text-decoration:underline">${esc(b.cta || 'See it')}</a>` : ''}
        </td></tr></table>`);
    }
    default: return '';
  }
}

// an email written before blocks: plain text, paragraphs split by a blank line
export function legacyBlocks(body) {
  const paras = String(body || '').trim().split(/\n\s*\n/).filter(Boolean);
  if (!paras.length) return [];
  return [{ id: 'legacy', type: 'text', html: paras.map(p => '<p>' + esc(p).replace(/\n/g, '<br>').replace(/\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)]/g, u => `<a href="${u}">${u}</a>`) + '</p>').join('') }];
}
export const blocksOf = email => (email && Array.isArray(email.blocks) && email.blocks.length ? email.blocks : legacyBlocks(email && email.body));

// the whole email as HTML.  foot: { address, unsubscribe (url or ''), reason (why they get it) }
export function renderEmail({ subject, preheader, blocks }, fields = {}, foot = {}) {
  const pre = fill(preheader || '', fields, true);
  const body = (blocks || []).map(b => blockHtml(b, fields)).join('');
  const footer = (foot.address || foot.unsubscribe || foot.reason) ? `
    <tr><td style="padding:28px 40px 36px;border-top:1px solid ${BRAND.line}">
      <div style="font-family:${BRAND.mono};font-size:11px;line-height:1.7;letter-spacing:.04em;color:${BRAND.muted}">
        ${foot.reason ? esc(foot.reason) + '<br>' : ''}${foot.address ? esc(foot.address) + '<br>' : ''}
        ${foot.unsubscribe ? `<a href="${esc(foot.unsubscribe)}" style="color:${BRAND.muted};text-decoration:underline">Unsubscribe</a>` : ''}
      </div></td></tr>` : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only">
<title>${fill(subject || '', fields, true)}</title>
<link href="https://fonts.googleapis.com/css2?family=Libre+Caslon+Text:ital@0;1&family=Space+Mono&display=swap" rel="stylesheet">
<style>a{color:${BRAND.ink}} @media (max-width:620px){ .ft-card{width:100%!important} .ft-pad td{padding-left:22px!important;padding-right:22px!important} }</style></head>
<body style="margin:0;padding:0;background:${BRAND.page}">
${pre ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${pre}${'&nbsp;&zwnj;'.repeat(40)}</div>` : ''}
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:${BRAND.page}"><tr><td align="center" style="padding:28px 12px">
  <table role="presentation" class="ft-card ft-pad" width="600" cellspacing="0" cellpadding="0" border="0" style="width:600px;max-width:600px;background:${BRAND.card}">
    <tr><td align="center" style="padding:34px 40px 28px"><a href="${BRAND.site}"><img src="${BRAND.logo}" width="44" height="44" alt="Foreign Tongues" style="display:block;border:0;width:44px;height:44px"></a></td></tr>
    ${body}
    <tr><td style="height:12px;font-size:0;line-height:0">&nbsp;</td></tr>
    ${footer}
  </table>
</td></tr></table></body></html>`;
}

// the plain-text copy
export function renderText({ blocks }, fields = {}, foot = {}) {
  const strip = h => String(h || '').replace(/<li>/g, '• ').replace(/<br\s*\/?>/g, '\n').replace(/<\/(p|div|li|ul|ol|blockquote)>/g, '\n')
    .replace(/<a [^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/g, (m, u, t) => (t === u ? u : `${t} (${u})`)).replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  const parts = (blocks || []).map(b => {
    if (b.type === 'heading') return fill(b.text, fields);
    if (b.type === 'text') return fill(strip(b.html), fields).replace(/\n{3,}/g, '\n\n').trim();
    if (b.type === 'button') { const u = safeUrl(fill(b.url, fields)); return u ? `${fill(b.label, fields)}: ${u}` : ''; }
    if (b.type === 'product') return [b.title, b.price, b.url].filter(Boolean).join('\n');
    if (b.type === 'image') return b.alt ? `[${b.alt}]` : '';
    if (b.type === 'divider') return '—';
    return '';
  }).filter(Boolean);
  if (foot.reason) parts.push(foot.reason);
  if (foot.address) parts.push(foot.address);
  if (foot.unsubscribe) parts.push('Unsubscribe: ' + foot.unsubscribe);
  return parts.join('\n\n');
}
