// Unit tests for src/Logic.gs, run with: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const L = require(path.join(__dirname, '..', 'src', 'Logic.gs'));

test('phone numbers are reduced to 10 valid digits', () => {
  assert.equal(L.normalisePhone('+91 98765-43210'), '9876543210');
  assert.equal(L.normalisePhone('098765 43210'), '9876543210');
  assert.equal(L.normalisePhone('9876543210'), '9876543210');
  assert.equal(L.normalisePhone('12345'), '');
  assert.equal(L.normalisePhone('5876543210'), '');  // Indian mobiles start with 6-9
});

test('emails are trimmed, lower-cased and checked', () => {
  assert.equal(L.normaliseEmail('  Someone@Example.COM '), 'someone@example.com');
  assert.equal(L.normaliseEmail('not-an-email'), '');
});

test('duplicates match on phone or email inside the window only', () => {
  const day = 24 * 3600 * 1000;
  const now = new Date('2026-11-30T12:00:00');
  const existing = [
    { id: 'L-00001', phone: '9876543210', email: '', createdAt: new Date(now - 40 * day) },
    { id: 'L-00002', phone: '9000000001', email: 'a@example.com', createdAt: new Date(now - 5 * day) }
  ];
  assert.equal(L.findDuplicate({ phone: '9876543210', email: '', createdAt: now }, existing, 30), null);
  assert.equal(L.findDuplicate({ phone: '', email: 'a@example.com', createdAt: now }, existing, 30).id, 'L-00002');
  assert.equal(L.findDuplicate({ phone: '', email: '', createdAt: now }, existing, 30), null);
});

test('round robin skips inactive members and wraps around', () => {
  const team = [
    { name: 'A', email: 'a@x.com', active: true },
    { name: 'B', email: 'b@x.com', active: false },
    { name: 'C', email: 'c@x.com', active: true }
  ];
  assert.equal(L.nextAssignee(team, '').name, 'A');
  assert.equal(L.nextAssignee(team, 'a@x.com').name, 'C');
  assert.equal(L.nextAssignee(team, 'c@x.com').name, 'A');
  assert.equal(L.nextAssignee(team, 'b@x.com').name, 'A');  // last owner since deactivated
  assert.throws(() => L.nextAssignee([{ name: 'B', email: 'b', active: false }], ''));
});

test('follow-up time counts working hours only', () => {
  // Saturday 18:00 + 2 working hours -> Monday 11:00 (Sunday is off, day ends 19:00)
  const due = L.followUpDue(new Date('2026-11-28T18:00:00'), 2);
  assert.equal(due.toString(), new Date('2026-11-30T11:00:00').toString());
  // before opening: 08:30 + 2h -> 12:00 the same day
  assert.equal(L.followUpDue(new Date('2026-12-01T08:30:00'), 2).toString(),
               new Date('2026-12-01T12:00:00').toString());
});

test('overdue list and daily digest', () => {
  const now = new Date('2026-11-30T15:00:00');
  const leads = [
    { owner: 'A', status: 'New', followUpAt: new Date('2026-11-30T11:00:00'), createdAt: new Date('2026-11-30T09:00:00') },
    { owner: 'A', status: 'Won', followUpAt: new Date('2026-11-29T11:00:00'), createdAt: new Date('2026-11-20T09:00:00') },
    { owner: 'B', status: 'Contacted', followUpAt: new Date('2026-11-30T17:00:00'), createdAt: new Date('2026-11-28T09:00:00') }
  ];
  assert.equal(L.overdueLeads(leads, now).length, 1);
  assert.deepEqual(L.buildDigest(leads, now), [
    { owner: 'A', newToday: 1, open: 1, overdue: 1 },
    { owner: 'B', newToday: 0, open: 1, overdue: 0 }
  ]);
  assert.match(L.formatDigest(L.buildDigest(leads, now), now), /Lead summary for/);
});
