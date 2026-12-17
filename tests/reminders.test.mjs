// send-reminders logic (supabase/functions/send-reminders/core.ts) with a fake database and a fake push sender.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runReminders } from '../supabase/functions/send-reminders/core.ts';

const U = 'user-1';
// 2026-12-17 14:10 UTC = 16:10 in Cairo (UTC+2), a Thursday.
const NOW = () => new Date('2026-12-17T14:10:00Z');

// Minimal chainable fake of the supabase-js query builder. Filters are ignored: the test data is already "due".
function fakeDb({ fail = {}, pushLog = [], failInsertCode = null } = {}) {
  const tables = {
    settings: [{ user_id: U, timezone: 'Africa/Cairo', morning_time: '16:05:00', review_day: 5, review_time: '17:00:00' }],
    quotations: [{ quote_no: 'Q-1', follow_up_date: '2026-12-17', status: 'sent' }],
    projects: [], activities: [],
    push_subscriptions: [{ id: 's1', endpoint: 'https://web.push.apple.com/x', p256dh: 'p', auth: 'a' }],
  };
  const calls = [];
  const db = {
    pushLog, calls,
    from(table) {
      let op = 'select', row = null; const filt = {};
      const b = {
        select() { op = 'select'; return b; }, eq(c, v) { filt[c] = v; return b; }, is() { return b; }, lte() { return b; }, in() { return b; },
        insert(r) { op = 'insert'; row = r; return b; },
        delete() { op = 'delete'; return b; }, update() { op = 'update'; return b; },
        then(res, rej) {
          calls.push(`${op}:${table}`);
          let out;
          if (fail[table] && (op === 'select' || fail[table] === op)) out = { data: null, error: { message: `${table} down` } };
          else if (table === 'push_log' && op === 'insert') {
            if (failInsertCode) out = { error: { code: failInsertCode, message: 'push_log insert failed' } };
            else if (pushLog.some((x) => x.kind === row.kind && x.sent_on === row.sent_on)) out = { error: { code: '23505', message: 'duplicate' } };
            else { pushLog.push(row); out = { error: null }; }
          } else if (table === 'push_log' && op === 'delete') { pushLog.length = 0; out = { error: null }; }
          else if (table === 'push_log') out = { data: pushLog.filter((x) => x.kind === filt.kind && x.sent_on === filt.sent_on), error: null };
          else out = { data: tables[table] ?? [], error: null };
          return Promise.resolve(out).then(res, rej);
        },
      };
      return b;
    },
  };
  return db;
}
const mkPush = (fn) => { const sent = []; return { sent, push: async (sub, body) => { sent.push(JSON.parse(body)); if (fn) await fn(); } }; };

for (const table of ['quotations', 'projects', 'activities']) {
  test(`a failed ${table} read: error in report, nothing sent, no push_log row`, async () => {
    const db = fakeDb({ fail: { [table]: true } });
    const p = mkPush();
    const res = await runReminders({ db, push: p.push, now: NOW, log: () => {} });
    assert.equal(res.sent, 0);
    assert.equal(p.sent.length, 0);
    assert.equal(db.pushLog.length, 0);
    assert.match(String(res.report[0].error), new RegExp(`${table}: ${table} down`));
    assert.notEqual(res.report[0].morning, 'already sent today');
    assert.ok(!db.calls.includes('insert:push_log'));
  });
}

test('a failed settings read: error reported, nothing sent, no push_log', async () => {
  const db = fakeDb({ fail: { settings: true } });
  const p = mkPush();
  const res = await runReminders({ db, push: p.push, now: NOW, log: () => {} });
  assert.equal(res.ok, false);
  assert.match(res.report[0].error, /settings: settings down/);
  assert.equal(p.sent.length, 0);
  assert.equal(db.pushLog.length, 0);
});

test('the next run after a failed read sends normally', async () => {
  const bad = fakeDb({ fail: { quotations: true } });
  await runReminders({ db: bad, push: mkPush().push, now: NOW, log: () => {} });
  const good = fakeDb({ pushLog: bad.pushLog });
  const p = mkPush();
  const res = await runReminders({ db: good, push: p.push, now: NOW, log: () => {} });
  assert.equal(res.sent, 1);
  assert.equal(good.pushLog.length, 1);
});

test('"already sent today" only when the insert hits the unique key (push_log has the row)', async () => {
  const dup = fakeDb({ pushLog: [{ kind: 'morning', sent_on: '2026-12-17' }] });
  const p = mkPush();
  const r = await runReminders({ db: dup, push: p.push, now: NOW, log: () => {} });
  assert.equal(r.report[0].morning, 'already sent today');
  assert.equal(p.sent.length, 0);
});

test('insert failure (not a duplicate): nothing is sent, error in the report, not called "already sent today"', async () => {
  const db = fakeDb({ failInsertCode: '42501' });
  const p = mkPush();
  const res = await runReminders({ db, push: p.push, now: NOW, log: () => {} });
  assert.equal(res.sent, 0);
  assert.equal(p.sent.length, 0);
  assert.equal(db.pushLog.length, 0);
  assert.equal(res.report[0].pushLogError, 'push_log insert failed');
  assert.notEqual(res.report[0].morning, 'already sent today');
  assert.match(res.report[0].morning, /push_log write failed/);
});

test('two runs at the same moment send once', async () => {
  const db = fakeDb();
  const p = mkPush(async () => { await new Promise((r) => setTimeout(r, 5)); });
  const [a, b] = await Promise.all([
    runReminders({ db, push: p.push, now: NOW, log: () => {} }),
    runReminders({ db, push: p.push, now: NOW, log: () => {} }),
  ]);
  assert.equal(p.sent.length, 1);
  assert.equal(a.sent + b.sent, 1);
  assert.deepEqual([a.report[0].morning, b.report[0].morning].sort(), ['already sent today', 'sent to 1']);
  assert.equal(db.pushLog.length, 1);
});

test('happy path sends once, second run says already sent today', async () => {
  const db = fakeDb();
  const p = mkPush();
  const r1 = await runReminders({ db, push: p.push, now: NOW, log: () => {} });
  assert.equal(r1.sent, 1);
  assert.equal(r1.report[0].morning, 'sent to 1');
  assert.equal(db.pushLog.length, 1);
  const r2 = await runReminders({ db, push: p.push, now: NOW, log: () => {} });
  assert.equal(r2.sent, 0);
  assert.equal(r2.report[0].morning, 'already sent today');
  assert.equal(p.sent.length, 1);
});

test('too early in Cairo time is not sent (uses the user time zone, not UTC)', async () => {
  const db = fakeDb();
  const p = mkPush();
  const res = await runReminders({ db, push: p.push, now: () => new Date('2026-12-17T14:00:00Z'), log: () => {} }); // 16:00 Cairo, morning is 16:05
  assert.equal(res.report[0].morning, 'too early');
  assert.equal(p.sent.length, 0);
});

test('send failure deletes the push_log row, so the next run retries', async () => {
  const db = fakeDb();
  const p = mkPush(async () => { throw Object.assign(new Error('boom'), { statusCode: 500 }); });
  const res = await runReminders({ db, push: p.push, now: NOW, log: () => {} });
  assert.equal(res.sent, 0);
  assert.equal(db.pushLog.length, 0);
  assert.equal(res.report[0].morning, 'send failed, will retry');
  const i = db.calls.indexOf('insert:push_log');
  assert.ok(i >= 0 && db.calls.indexOf('delete:push_log') > i, 'row was inserted, then deleted');
});

test('a failed devices read: error reported, nothing sent, push_log NOT written, next run still sends', async () => {
  const bad = fakeDb({ fail: { push_subscriptions: true } });
  const p1 = mkPush();
  const r1 = await runReminders({ db: bad, push: p1.push, now: NOW, log: () => {} });
  assert.equal(r1.sent, 0);
  assert.equal(p1.sent.length, 0);
  assert.equal(bad.pushLog.length, 0);
  assert.ok(!bad.calls.includes('insert:push_log'));
  assert.equal(r1.report[0].subError, 'push_subscriptions down');
  assert.match(r1.report[0].morning, /devices read failed/);

  const good = fakeDb({ pushLog: bad.pushLog });
  const p2 = mkPush();
  const r2 = await runReminders({ db: good, push: p2.push, now: NOW, log: () => {} });
  assert.equal(r2.sent, 1);
  assert.equal(good.pushLog.length, 1);
});

// Friday 2026-12-18, 17:10 Cairo = 15:10 UTC. Review is due (review_day 5, 17:00) and so is the morning summary.
const FRIDAY = () => new Date('2026-12-18T15:10:00Z');

test('Weekly review is NOT sent when the quotes read fails; error in the report; no push_log row', async () => {
  const db = fakeDb({ fail: { quotations: true } });
  const p = mkPush();
  const res = await runReminders({ db, push: p.push, now: FRIDAY, log: () => {} });
  assert.equal(res.sent, 0);
  assert.equal(p.sent.length, 0);
  assert.equal(db.pushLog.length, 0);
  assert.match(String(res.report[0].error), /quotations: quotations down/);
  assert.match(res.report[0].review, /read failed/);
  assert.ok(!db.calls.includes('insert:push_log'));
});

test('Weekly review is sent on Friday after 17:00 when reads work, once a day', async () => {
  const db = fakeDb();
  const p = mkPush();
  const r1 = await runReminders({ db, push: p.push, now: FRIDAY, log: () => {} });
  assert.equal(r1.report[0].review, 'sent to 1');
  assert.ok(p.sent.some((x) => x.title === 'Weekly review'));
  const r2 = await runReminders({ db, push: p.push, now: FRIDAY, log: () => {} });
  assert.equal(r2.report[0].review, 'already sent today');
});
