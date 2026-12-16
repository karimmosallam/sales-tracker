// Web push subscription for this device. The server side is supabase/functions/send-reminders.
// iPhone: works only when the app runs from the Home Screen (iOS 16.4+), after the user taps Allow.

import { VAPID_PUBLIC_KEY, DEMO } from './config.js';
import { store } from './store.js';

function b64ToUint8(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

export async function pushState() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return 'Not supported here (on iPhone, open the app from the Home Screen)';
  if (Notification.permission === 'denied') return 'Blocked in system settings';
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  return sub ? 'On' : 'Off';
}

export async function enablePush() {
  if (DEMO) throw new Error('Notifications need the Supabase setup first.');
  if (!VAPID_PUBLIC_KEY) throw new Error('VAPID public key is missing in js/config.js.');
  if (!('PushManager' in window)) throw new Error('Open the app from the Home Screen to allow notifications.');
  const perm = await Notification.requestPermission(); // must run from a tap
  if (perm !== 'granted') throw new Error('Notifications were not allowed.');
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription())
    || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToUint8(VAPID_PUBLIC_KEY) }));
  const json = sub.toJSON();
  const { error } = await store.backend.client.from('push_subscriptions').upsert({
    endpoint: json.endpoint, p256dh: json.keys.p256dh, auth: json.keys.auth,
    device_label: /iPhone|iPad/.test(navigator.userAgent) ? 'iPhone' : 'Laptop', deleted_at: null,
  }, { onConflict: 'endpoint' });
  if (error) throw error;
}
