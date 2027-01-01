// Running inside FT Maison (the FT apps in one window, repo ft-maison): Maison signs in once and hands each app a
// sign-in of its own, which the app then renews by itself. Each renewed one goes back to Maison, which keeps it: Safari
// forgets what an app inside another page has saved as soon as the window closes. Opened on its own, the app does none of this.
// Keep this file the same in every FT app.
const ORIGINS = ['https://maison.foreigntongues.com', 'https://ft-maison.vercel.app'];   // the only pages a sign-in is taken from
let home = null;   // Maison's address, once it has answered

export const framed = window.parent !== window;
// tell Maison: 'in' (signed in), 'none' (no sign-in), 'denied' (this account can't use the app), 'signout'. False outside Maison.
export function tell(what, more) { if (!home) return false; window.parent.postMessage({ ftm: what, ...more }, home); return true; }

// Maison's row of tabs sits over the top of the page, right of the sidebar, in line with the logo: leave it 62 px there.
// (Only from `min` px wide. Narrower, where the app has no sidebar, Maison puts its tabs above the app instead.)
function room(min) {
  if (!(min > 0)) return;
  const st = document.createElement('style');
  st.textContent = `@media (min-width: ${+min}px) {
    .app > .main { padding-top: 78px; } .app > .main:has(.an-work, .fl-work) { padding-top: 64px; }
    .modal-wrap { padding-top: 78px; } .modal { max-height: calc(100vh - 98px); }
    .prompter-wrap, .composer.wild > .stack:first-child, .compose-preview { top: 78px; }
    .prompter { max-height: calc(100vh - 200px); } .pv-frame { max-height: calc(100vh - 220px); } .stage { height: calc(100vh - 196px); }
  }`;
  document.head.append(st);
}

export async function fromMaison(sb) {
  const from = await new Promise(done => {
    const end = d => { clearTimeout(t); removeEventListener('message', on); done(d); };
    const on = e => { if (e.source !== window.parent || !ORIGINS.includes(e.origin) || !e.data || e.data.ftm !== 'session') return; home = e.origin; room(e.data.min); end(e.data); };
    const t = setTimeout(() => end(null), 2500);
    addEventListener('message', on);
    for (const o of ORIGINS) window.parent.postMessage({ ftm: 'hello' }, o);
  });
  if (!home) return;
  const report = s => tell('session', { session: { access_token: s.access_token, refresh_token: s.refresh_token } });
  sb.auth.onAuthStateChange((ev, s) => { if (s && (ev === 'SIGNED_IN' || ev === 'TOKEN_REFRESHED')) report(s); });
  // the app's own sign-in if it still has one, unless someone has just signed in to Maison; otherwise the one Maison kept
  const { data } = await sb.auth.getSession(), own = data && data.session;
  if (own && !from.fresh) return report(own);
  if (!from.session) return own ? report(own) : tell('none');
  const { data: got, error } = await sb.auth.setSession({ access_token: from.session.access_token, refresh_token: from.session.refresh_token });
  if (!error && got && got.session) return report(got.session);
  if (error && error.status >= 400 && error.status < 500 && error.status !== 429) tell('none');
}
