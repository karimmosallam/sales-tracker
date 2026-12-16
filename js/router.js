// Hash router: "#/projects/123" -> screen function. Screens return a DOM element.

import { store } from './store.js';

const routes = [];
let mountEl;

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

export function start(el) {
  mountEl = el;
  window.addEventListener('hashchange', () => render());
  let t;
  store.on(() => { clearTimeout(t); t = setTimeout(() => render({ keepScroll: true }), 30); });
  render();
}
