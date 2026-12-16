// App start: sign in, optional app lock, load data, routes, service worker.

import { h, toast } from './ui.js';
import { store } from './store.js';
import { route, start, go } from './router.js';
import { DEMO, ALLOW_SIGNUP } from './config.js';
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

function loginScreen() {
  return new Promise((resolve) => {
    const email = h('input', { type: 'email', placeholder: 'Email', autocomplete: 'username' });
    const pass = h('input', { type: 'password', placeholder: 'Password', autocomplete: 'current-password' });
    const go_ = async (signup) => {
      try {
        // supabase-js treats an empty email as an anonymous sign-in and shows a confusing error
        if (!email.value.trim() || !pass.value) { toast('Enter your email and password.', 'red'); return; }
        if (signup) { await store.backend.signUp(email.value.trim(), pass.value); toast('Account created. Check your email if confirmation is on, then sign in.'); return; }
        await store.backend.signIn(email.value.trim(), pass.value);
        resolve();
      } catch (e) { toast(e.message, 'red'); }
    };
    app.replaceChildren(h('div', { class: 'login' },
      h('h1', {}, 'Sales'), h('p', { class: 'hint' }, 'Sign in once on each device.'),
      email, pass,
      h('button', { class: 'btn primary wide', onclick: () => go_(false) }, 'Sign in'),
      ALLOW_SIGNUP ? h('button', { class: 'link', onclick: () => go_(true) }, 'Create account (first time only)') : null));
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

async function boot() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
  try {
    await store.init();
    if (!DEMO && !(await store.session())) await loginScreen();
    await requireUnlock();
    app.replaceChildren(h('p', { class: 'hint center' }, 'Loading…'));
    await store.loadAll();
  } catch (e) {
    app.replaceChildren(h('div', { class: 'card warn' }, h('p', {}, `Could not start: ${e.message}`), h('button', { class: 'btn', onclick: () => location.reload() }, 'Try again')));
    return;
  }
  document.body.classList.add('ready');
  routes();
  start(app);
  if (!store.list('employers').length) { toast('Start by adding your employer'); go('/settings'); }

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
