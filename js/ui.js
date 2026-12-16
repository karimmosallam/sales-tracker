// Small DOM helpers. No framework: h() builds elements, the rest are reusable pieces.

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v; // only for trusted, static markup (icons)
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  append(el, kids);
  return el;
}

function append(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}

export const $ = (sel, root = document) => root.querySelector(sel);

// ---------- toast ----------
let toastTimer;
export function toast(msg, tone = '') {
  let t = $('#toast');
  if (!t) { t = h('div', { id: 'toast', role: 'status' }); document.body.append(t); }
  t.textContent = msg;
  t.className = `show ${tone}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = ''; }, 2600);
}

/**
 * Runs a save/delete and shows one shared message if it fails, so a failed tap never looks like it worked.
 * Returns the result, or undefined when it failed.
 */
export async function attempt(fn, okMsg) {
  try {
    const out = await fn();
    if (okMsg) toast(okMsg);
    return out;
  } catch (e) {
    toast(`Not saved: ${e?.message || 'please try again'}`, 'red');
    return undefined;
  }
}

// ---------- bottom sheet ----------
/** Opens a bottom sheet. Returns { close, body }. */
export function sheet(title, content, { actions = [], onClose } = {}) {
  const back = h('div', { class: 'sheet-back' });
  const close = () => { back.classList.remove('open'); setTimeout(() => back.remove(), 200); onClose?.(); };
  const panel = h('div', { class: 'sheet', role: 'dialog', 'aria-label': title },
    h('div', { class: 'sheet-head' },
      h('button', { class: 'link', onclick: close }, 'Cancel'),
      h('strong', {}, title),
      h('span', { class: 'sheet-actions' }, actions)),
    h('div', { class: 'sheet-body' }, content));
  back.append(panel);
  back.addEventListener('click', (e) => { if (e.target === back) close(); });
  document.body.append(back);
  requestAnimationFrame(() => back.classList.add('open'));
  return { close, body: panel };
}

export function confirmBox(text) {
  return Promise.resolve(window.confirm(text));
}

// ---------- building blocks ----------
export function chips(options, selected, onPick, { multi = false } = {}) {
  const wrap = h('div', { class: 'chips' });
  const sel = new Set(multi ? selected || [] : [selected]);
  const render = () => {
    wrap.replaceChildren(...options.map((o) => h('button', {
      type: 'button',
      class: `chip ${sel.has(o.value) ? 'on' : ''}`,
      onclick: () => {
        if (multi) { sel.has(o.value) ? sel.delete(o.value) : sel.add(o.value); onPick([...sel]); }
        else { sel.clear(); sel.add(o.value); onPick(o.value); }
        render();
      },
    }, o.label)));
  };
  render();
  return wrap;
}

/** A tappable list row. tone: '', 'red', 'amber', 'green', 'navy'. */
export function row({ title, sub, badge, tone = '', onClick, right }) {
  return h(onClick ? 'button' : 'div', { class: `row ${tone ? 'tone-' + tone : ''}`, onclick: onClick, type: onClick ? 'button' : null },
    h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, title), sub ? h('div', { class: 'row-sub' }, sub) : null),
    badge ? h('span', { class: `badge ${tone ? 'b-' + tone : ''}` }, badge) : null,
    right || null);
}

export function section(title, ...kids) {
  return h('section', { class: 'card' }, title ? h('h3', {}, title) : null, ...kids);
}

export function empty(text) {
  return h('p', { class: 'empty' }, text);
}

export function header(title, { back, actions = [] } = {}) {
  return h('header', { class: 'top' },
    back ? h('button', { class: 'link back', onclick: () => history.back(), 'aria-label': 'Back' }, '‹ Back') : h('span'),
    h('h1', {}, title),
    h('span', { class: 'top-actions' }, actions));
}

export function button(text, onClick, cls = 'btn') {
  return h('button', { type: 'button', class: cls, onclick: onClick }, text);
}

export function link(url, text = 'Open link') {
  if (!url) return null;
  const safe = /^https?:\/\//i.test(url) ? url : null; // never render javascript: or other schemes
  return safe ? h('a', { href: safe, target: '_blank', rel: 'noopener' }, text) : null;
}

export function progress(pctValue, tone = 'navy') {
  return h('div', { class: 'bar' }, h('div', { class: `bar-fill t-${tone}`, style: { width: `${Math.min(100, Math.max(0, pctValue))}%` } }));
}
