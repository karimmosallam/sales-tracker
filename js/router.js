// Hash router: "#/projects/123" -> screen function. Screens return a DOM element.

import { store } from './store.js';

const routes = [];
let mountEl;
let waiting = false; // a background refresh is not on screen yet
let stopped = false;

export function route(pattern, screen) {
  const re = new RegExp(`^${pattern.replace(/:(\w+)/g, '(?<$1>[^/?]+)')}$`);
  routes.push({ re, screen });
}

export function go(path) {
  if (location.hash === `#${path}`) render();
  else location.hash = `#${path}`;
}

/** Current query string values, e.g. #/quotes?f=due -> { f: 'due' }. */
export function query() {
  const q = location.hash.split('?')[1] || '';
  return Object.fromEntries(new URLSearchParams(q));
}

export function render({ keepScroll = false } = {}) {
  if (stopped) return;
  waiting = false;
  const path = (location.hash.slice(1) || '/home').split('?')[0];
  const y = window.scrollY;
  for (const r of routes) {
    const m = path.match(r.re);
    if (!m) continue;
    const el = r.screen(m.groups || {});
    mountEl.replaceChildren(el);
    document.querySelectorAll('.tabbar a').forEach((a) => a.classList.toggle('on', path.startsWith(a.dataset.tab)));
    window.scrollTo(0, keepScroll ? y : 0);
    return;
  }
  location.hash = '#/home';
}

/** The user is in a field, or has text in a search box: a redraw now would wipe it. */
function typing() {
  const a = document.activeElement;
  if (a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName) && mountEl.contains(a)) return true;
  return !!mountEl.querySelector('input[type=search]')?.value;
}

/** No more screens: the login is no longer valid. The page reloads after signing in again. */
export function stop() { stopped = true; }

export function start(el) {
  mountEl = el;
  stopped = false;
  window.addEventListener('hashchange', () => render());
  let t;
  const draw = () => { if (!waiting || !typing()) render({ keepScroll: true }); };
  store.on(({ refresh = false } = {}) => { waiting = refresh; clearTimeout(t); t = setTimeout(draw, 30); });
  // Done typing: show the refresh that waited. The delay lets the tap that left the field finish first.
  const later = () => { if (waiting) setTimeout(() => { if (waiting) draw(); }, 500); };
  el.addEventListener('focusout', later);
  el.addEventListener('input', later);
  render();
}
