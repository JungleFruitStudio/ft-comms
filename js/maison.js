// Running inside FT Maison (the FT apps in one window, repo ft-maison): Maison signs in once and hands each app a
// sign-in of its own, which the app then keeps and renews by itself. Opened on its own, the app does none of this.
// Keep this file the same in every FT app.
const ORIGINS = ['https://maison.foreigntongues.com', 'https://maison-seven-ecru.vercel.app'];   // the only pages a sign-in is taken from
let home = null;   // Maison's address, once it has answered

export const framed = window.parent !== window;
// tell Maison: 'in' (signed in), 'none' (no sign-in), 'denied' (this account can't use the app), 'signout'. False outside Maison.
export function tell(what) { if (!home) return false; window.parent.postMessage({ ftm: what }, home); return true; }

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
  const session = await new Promise(done => {
    const end = s => { clearTimeout(t); removeEventListener('message', on); done(s); };
    const on = e => { if (e.source !== window.parent || !ORIGINS.includes(e.origin) || !e.data || e.data.ftm !== 'session') return; home = e.origin; room(e.data.min); end(e.data.session || null); };
    const t = setTimeout(() => end(null), 2500);
    addEventListener('message', on);
    for (const o of ORIGINS) window.parent.postMessage({ ftm: 'hello' }, o);
  });
  if (!home) return;
  if (session) {
    const { error } = await sb.auth.setSession({ access_token: session.access_token, refresh_token: session.refresh_token });
    if (!error) return tell('in');
    if (error.status >= 400 && error.status < 500 && error.status !== 429) tell('none');
    return;
  }
  const { data } = await sb.auth.getSession();
  tell(data && data.session ? 'in' : 'none');
}
