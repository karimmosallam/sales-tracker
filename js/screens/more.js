// "More" tab: the less frequent screens.

import { h, header, row } from '../ui.js';
import { go } from '../router.js';

export function MoreScreen() {
  const items = [
    ['Weekly review', '/review', 'What moved and what is stuck'],
    ['Activities', '/activities', 'Visits, calls, meetings'],
    ['Contacts', '/contacts', 'Companies and people'],
    ['Competitors', '/competitors', 'Suppliers, brands and prices seen'],
    ['Search', '/search', 'Find anything'],
    ['Settings', '/settings', 'Employer, target, notifications, import and export'],
  ];
  return h('div', {}, header('More'), h('div', { class: 'card list' }, items.map(([t, to, sub]) => row({ title: t, sub, onClick: () => go(to) }))));
}
