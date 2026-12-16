// Optional app lock for this device (off by default). PIN is stored as a salted SHA-256 hash
// in this browser only. It is a privacy screen, not encryption: the Supabase login protects the data.
// Face ID (passkey) is postponed (decision 15 Dec). The iPhone's own lock plus this optional PIN are enough for now.

import { h, toast } from './ui.js';

const KEY = 'st-lock';

async function hash(pin, salt) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${pin}`));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const lockEnabled = () => !!localStorage.getItem(KEY);
export const disableLock = () => localStorage.removeItem(KEY);

export async function setupLock() {
  const pin = prompt('Choose a 4 to 6 digit PIN');
  if (!pin) return;
  if (!/^\d{4,6}$/.test(pin)) { toast('PIN must be 4 to 6 digits', 'red'); return; }
  if (prompt('Type the PIN again') !== pin) { toast('PINs did not match', 'red'); return; }
  const salt = crypto.randomUUID();
  localStorage.setItem(KEY, JSON.stringify({ salt, hash: await hash(pin, salt) }));
  toast('App lock on');
}

/** Shows the lock screen if enabled. Resolves when unlocked. */
export function requireUnlock() {
  if (!lockEnabled()) return Promise.resolve();
  const { salt, hash: want } = JSON.parse(localStorage.getItem(KEY));
  return new Promise((resolve) => {
    const input = h('input', { type: 'password', inputmode: 'numeric', autocomplete: 'off', maxlength: 6, class: 'pin', placeholder: 'PIN' });
    const tryIt = async () => {
      if ((await hash(input.value, salt)) === want) { screen.remove(); resolve(); } else { input.value = ''; toast('Wrong PIN', 'red'); }
    };
    input.addEventListener('input', () => { if (input.value.length >= 4) tryIt(); });
    const screen = h('div', { class: 'lock' }, h('h2', {}, 'Sales'), input,
      h('p', { class: 'hint' }, 'Forgot the PIN? Sign out from another device or clear this site data.'));
    document.body.append(screen);
    setTimeout(() => input.focus(), 100);
  });
}
