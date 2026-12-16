// Tiny fake DOM shared by the tests that render screens and forms (no browser needed).
// ---------- tiny fake DOM ----------
export class El {
  constructor(tag) { this.tagName = tag.toUpperCase(); this.children = []; this.attrs = {}; this.style = {}; this.listeners = {}; this.hidden = false; this.value = ''; this.dataset = {};
    const self = this; this.classList = { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, toggle(c, on) { on ? this._s.add(c) : this._s.delete(c); }, contains(c) { return this._s.has(c); } }; this._self = self; }
  set className(v) { this.classList._s = new Set(String(v).split(/\s+/).filter(Boolean)); } get className() { return [...this.classList._s].join(' '); }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'value') this.value = String(v); }
  getAttribute(k) { return this.attrs[k]; }
  addEventListener(t, fn) { (this.listeners[t] ||= []).push(fn); }
  append(...n) { for (const x of n) { if (x && typeof x === 'object') x.parentElement = this; this.children.push(x); } }
  replaceChildren(...n) { this.children = []; this.append(...n); }
  remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter((c) => c !== this); }
  querySelector() { return null; } querySelectorAll() { return []; }
  focus() {} after() {}
  get textContent() { return this.children.map((c) => (typeof c === 'object' ? c.textContent : String(c))).join(''); }
  set textContent(v) { this.children = [String(v)]; }
  set innerHTML(v) { this.children = [String(v)]; }
}
class Text { constructor(t) { this.textContent = t; } }
globalThis.Node = El;
const body = new El('body');
globalThis.document = { createElement: (t) => new El(t), createTextNode: (t) => new Text(t), body, querySelector: () => null, querySelectorAll: () => [], getElementById: () => new El('main'), addEventListener() {}, visibilityState: 'visible' };
globalThis.window = { scrollY: 0, scrollTo() {}, addEventListener() {}, confirm: () => true };
const mem = {};
globalThis.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true, userAgent: 'node' }, configurable: true });
globalThis.location = { hash: '#/home' };
globalThis.history = { back() {} };
globalThis.requestAnimationFrame = (f) => f();
globalThis.__ST_FORCE_DEMO ??= true; // tests never touch the real Supabase project
export { body };
