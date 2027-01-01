// The sidebar's little clock: where you are and its weather (an icon and the temperature), then the day, the date
// and the time (New York time, the brand's clock). The place comes from FTS's /api/version?where=1 (roughly, from the network
// address; Brooklyn if it can't tell); the weather from Open-Meteo (no key needed), refreshed every 20 minutes.
// The same file in every FT app, as is css/corner.css, which styles it.
const WHERE = 'https://fts.junglefruit.co/api/version?where=1';   // answers the FT apps' pages only (the list is in that file)
const TZ = 'America/New_York';
let place = { name: 'Brooklyn, NY', lat: 40.682, lon: -73.979 };
async function locate() {
  try {
    const j = await (await fetch(WHERE)).json();
    if (j.lat != null) place = { name: [j.city, j.country === 'US' ? j.region : j.region || j.country].filter(Boolean).join(', ') || place.name, lat: j.lat, lon: j.lon };
  } catch (e) {}
}

// line icons in the app's stroke style
const sun = '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>';
const moon = '<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z"/>';
const cloud = '<path d="M7 18h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7 9.5 4.25 4.25 0 0 0 7 18z"/>';
const ICONS = {
  clear: d => d ? sun : moon,
  partly: d => (d ? '<circle cx="8.5" cy="8.5" r="3"/><path d="M8.5 2.5v1.2M2.5 8.5h1.2M4.3 4.3l.9.9M12.7 4.3l-.9.9"/>' : '<path d="M12 8.5A4.5 4.5 0 0 1 6.5 3a4.5 4.5 0 1 0 5.5 5.5z"/>') + '<path d="M9 20h8a3.5 3.5 0 0 0 .5-6.96A4.8 4.8 0 0 0 8.6 12.2 3.9 3.9 0 0 0 9 20z" fill="var(--bg)"/>',
  cloud: () => cloud,
  fog: () => '<path d="M4 9h16M6 13h12M4 17h16"/>',
  drizzle: () => '<path d="M7 14h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7 5.5 4.25 4.25 0 0 0 7 14z"/><path d="M9 17.5v1M13 17.5v1M17 17.5v1"/>',
  rain: () => '<path d="M7 14h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7 5.5 4.25 4.25 0 0 0 7 14z"/><path d="M9 16.5l-1 3M13 16.5l-1 3M17 16.5l-1 3"/>',
  snow: () => '<path d="M7 14h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7 5.5 4.25 4.25 0 0 0 7 14z"/><circle cx="9" cy="18" r=".6"/><circle cx="13" cy="19.5" r=".6"/><circle cx="17" cy="18" r=".6"/>',
  storm: () => '<path d="M7 14h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7 5.5 4.25 4.25 0 0 0 7 14z"/><path d="M12.5 15l-2 3.5h3l-2 3.5"/>',
};
// WMO weather codes → icon and words
function kind(code) {
  if (code <= 1) return ['clear', code ? 'Mostly clear' : 'Clear'];
  if (code === 2) return ['partly', 'Partly cloudy'];
  if (code === 3) return ['cloud', 'Overcast'];
  if (code === 45 || code === 48) return ['fog', 'Fog'];
  if (code >= 51 && code <= 57) return ['drizzle', 'Drizzle'];
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return ['rain', code >= 80 ? 'Showers' : 'Rain'];
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return ['snow', 'Snow'];
  if (code >= 95) return ['storm', 'Thunderstorm'];
  return ['cloud', 'Cloudy'];
}

let wx = null;
async function weather() {
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${place.lat}&longitude=${place.lon}&current=temperature_2m,weather_code,is_day&temperature_unit=fahrenheit&timezone=${encodeURIComponent(TZ)}`);
    const j = await r.json(), c = j.current;
    const [k, words] = kind(c.weather_code);
    wx = { k, words, day: !!c.is_day, t: Math.round(c.temperature_2m) };
  } catch (e) { /* no weather: the clock still shows the day, date and time */ }
  paint();
}

let el = null;
function paint() {
  if (!el) return;
  const now = new Date();
  const day = now.toLocaleDateString('en-US', { weekday: 'short', timeZone: TZ });
  const date = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: TZ });
  const time = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: TZ });
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const icon = wx ? `<svg class="wx" viewBox="0 0 24 24" aria-label="${wx.words}, ${wx.t}°F"><title>${esc(place.name)}: ${wx.words}</title>${ICONS[wx.k](wx.day)}</svg>` : '';
  el.innerHTML = `<div class="where">${icon}<span>${esc(place.name)}${wx ? ` ${wx.t}°` : ''}</span></div><span>${day}</span><span>${date}</span><span>${time}</span>`;
}

export function startClock(node) {
  el = node; paint(); locate().then(weather);
  // the time ticks over on the minute; the weather every 20 minutes
  const ms = 60000 - (Date.now() % 60000);
  setTimeout(() => { paint(); setInterval(paint, 60000); }, ms + 50);
  setInterval(weather, 20 * 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) paint(); });
}
