/**
 * Run the real rules in src/Logic.gs over one simulated week of enquiries,
 * without Google Sheets, and print what the system would do.
 *
 *   TZ=Asia/Kolkata node examples/simulate_day.js
 *
 * Names and numbers are made up. A fixed seed keeps the output the same each run.
 */
const L = require(require('node:path').join(__dirname, '..', 'src', 'Logic.gs'));

let seed = 42;
function rand() { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }
function pick(a) { return a[Math.floor(rand() * a.length)]; }

const team = [
  { name: 'Rep 1', email: 'rep1@example.com', active: true },
  { name: 'Rep 2', email: 'rep2@example.com', active: true },
  { name: 'Rep 3', email: 'rep3@example.com', active: false }, // on leave: skipped
  { name: 'Rep 4', email: 'rep4@example.com', active: true },
];
const sources = ['Website', 'Google Ads', 'Facebook', 'Walk-in', 'Referral'];
const now = new Date(2026, 11, 7, 18, 0); // Mon 7 Dec 2026, 6 pm

const leads = [];
let last = '';
let duplicates = 0, invalid = 0;
const phones = [];

for (let i = 0; i < 120; i++) {
  // enquiries spread over the last 7 days, some outside working hours
  const createdAt = new Date(now.getTime() - rand() * 7 * 24 * 3600 * 1000);
  let rawPhone = rand() < 0.15 && phones.length ? pick(phones) : '9' + String(Math.floor(rand() * 1e9)).padStart(9, '0');
  if (rand() < 0.05) rawPhone = '12345';                       // junk number
  if (rand() < 0.3) rawPhone = '+91 ' + rawPhone;               // formatting noise
  const phone = L.normalisePhone(rawPhone);
  const email = L.normaliseEmail(rand() < 0.7 ? `lead${i}@example.com` : '');
  if (!phone && !email) { invalid++; continue; }
  phones.push(phone);

  const lead = { id: 'L' + String(i + 1).padStart(4, '0'), phone, email, createdAt, source: pick(sources) };
  const dup = L.findDuplicate(lead, leads.filter(l => l.createdAt < createdAt), 30);
  if (dup) { duplicates++; continue; }

  const owner = L.nextAssignee(team, last);
  last = owner.email;
  lead.owner = owner.name;
  lead.followUpAt = L.followUpDue(createdAt, 2);
  // older leads have usually moved on; a few are still waiting for a call back
  const ageDays = (now - createdAt) / (24 * 3600 * 1000);
  const stillOpen = ageDays < 1 ? 0.8 : ageDays < 3 ? 0.35 : 0.12;
  const r = rand();
  lead.status = r < stillOpen ? (rand() < 0.5 ? 'New' : 'Contacted') : (rand() < 0.7 ? 'Qualified' : 'Lost');
  leads.push(lead);
}

const overdue = L.overdueLeads(leads, now);
console.log(`Enquiries received      ${120}`);
console.log(`Invalid phone and email ${invalid}`);
console.log(`Duplicates (30 days)    ${duplicates}`);
console.log(`New leads assigned      ${leads.length}`);
console.log(`Overdue follow-ups      ${overdue.length}`);
console.log('');
console.log(L.formatDigest(L.buildDigest(leads, now), now));
