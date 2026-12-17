// App start: sign in, optional app lock, load data, routes, service worker.

import { h, toast } from './ui.js';
import { store } from './store.js';
import { route, start, stop, go } from './router.js';
import { DEMO } from './config.js';
import { requireUnlock, lockEnabled } from './lock.js';
import { HomeScreen } from './screens/home.js';
import { SearchScreen } from './screens/search.js';
import { ProjectsScreen, ProjectScreen } from './screens/projects.js';
import { QuotesScreen, QuoteScreen } from './screens/quotes.js';
import { MoneyScreen, PoScreen, InvoiceScreen } from './screens/money.js';
import { ContactsScreen, CompanyScreen, PersonScreen } from './screens/contacts.js';
import { CompetitorsScreen, CompetitorScreen } from './screens/competitors.js';
import { ActivitiesScreen, ActivityScreen } from './screens/activities.js';
import { ReviewScreen } from './screens/review.js';
import { SettingsScreen } from './screens/settings.js';
import { MoreScreen } from './screens/more.js';

const app = document.getElementById('app');
const splashHTML = app.innerHTML; // splash markup from index.html, kept before the first render replaces it

function loginScreen() {
  return new Promise((resolve) => {
    const email = h('input', { type: 'email', placeholder: 'Email', autocomplete: 'username' });
    const pass = h('input', { type: 'password', placeholder: 'Password', autocomplete: 'current-password' });
    const go_ = async () => {
      try {
        // an empty email would otherwise reach supabase-js as an anonymous sign-in
        if (!email.value.trim() || !pass.value) { toast('Enter your email and password.', 'red'); return; }
        await store.backend.signIn(email.value.trim(), pass.value);
        resolve();
      } catch (e) { toast(e.message, 'red'); }
    };
    app.replaceChildren(h('div', { class: 'login' },
      h('h1', {}, 'Sales'), h('p', { class: 'hint' }, 'Sign in once on each device.'),
      email, pass,
      h('button', { class: 'btn primary wide', onclick: () => go_() }, 'Sign in')));
  });
}

function routes() {
  route('/home', HomeScreen);
  route('/search', SearchScreen);
  route('/projects', ProjectsScreen);
  route('/project/:id', ProjectScreen);
  route('/quotes', QuotesScreen);
  route('/quote/:id', QuoteScreen);
  route('/money', () => MoneyScreen({ tab: 'pos' }));
  route('/money/:tab', MoneyScreen);
  route('/po/:id', PoScreen);
  route('/invoice/:id', InvoiceScreen);
  route('/contacts', ContactsScreen);
  route('/company/:id', CompanyScreen);
  route('/person/:id', PersonScreen);
  route('/competitors', CompetitorsScreen);
  route('/competitor/:id', CompetitorScreen);
  route('/activities', ActivitiesScreen);
  route('/activity/:id', ActivityScreen);
  route('/review', ReviewScreen);
  route('/settings', SettingsScreen);
  route('/more', MoreScreen);
}

/** The app opened from the offline copy: check the login and get fresh data without blocking the screen. */
async function refresh() {
  let session;
  try { session = await store.session(); } catch { session = store.backend.storedSession(); }
  if (!session) { // the server refused the login: close the data and ask to sign in, as at a normal start
    stop();
    document.body.classList.remove('ready');
    document.querySelectorAll('.sheet-back').forEach((s) => s.remove());
    await loginScreen();
    location.reload();
    return;
  }
  await store.loadAll();
  firstRun();
}

function firstRun() {
  if (!store.list('employers').length) { toast('Start by adding your employer'); go('/settings'); }
}

async function boot() {
  let fromCopy = false;
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
  try {
    await store.init();
    // Same user's offline copy on this device: show it at once (after the PIN), refresh below.
    // Without one: check the login and wait for the network.
    fromCopy = store.openCopy();
    if (!fromCopy && !DEMO && !(await store.session())) await loginScreen();
    await requireUnlock();
    if (!fromCopy) {
      app.innerHTML = splashHTML;
      await store.loadAll();
    }
  } catch (e) {
    app.replaceChildren(h('div', { class: 'card warn' }, h('p', {}, `Could not start: ${e.message}`), h('button', { class: 'btn', onclick: () => location.reload() }, 'Try again')));
    return;
  }
  document.body.classList.add('ready');
  routes();
  start(app);
  if (fromCopy) refresh().catch((e) => console.warn('Background refresh failed', e));
  else firstRun();

  // Coming back to the app: PIN again if the lock is on and the app was away for more than a minute,
  // then refresh (data may have changed on the laptop).
  let hiddenAt = 0;
  let unlocking = false;
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
    if (lockEnabled() && hiddenAt && Date.now() - hiddenAt > 60_000 && !unlocking) {
      unlocking = true;
      try { await requireUnlock(); } finally { unlocking = false; }
    }
    store.loadAll().catch(() => {});
  });
  window.addEventListener('online', () => store.loadAll().catch(() => {}));
}

boot();
