# Lead Automation on Google Sheets (sample)

A Google Apps Script project that turns a Google Form and a Google Sheet into a small lead-management system. Every enquiry is cleaned, checked for duplicates, assigned to the next salesperson in turn, and given a follow-up deadline. Owners get an email for each new lead and reminders when follow-ups are overdue, and the manager gets a daily summary.

> **This is a learning and portfolio sample.** Team members and addresses are placeholders (rep1@example.com). No code or data comes from any employer.

![One simulated week of enquiries](docs/simulated_week.svg)

## Flow

~~~
Google Form ──► onLeadFormSubmit
                 ├─ clean phone (10-digit Indian mobile) and email
                 ├─ duplicate check: same phone or email in the last 30 days
                 │     └─ yes: log as Duplicate, tell the original owner
                 ├─ round-robin to the next active team member
                 ├─ follow-up due in 2 working hours (10:00-19:00, Mon-Sat)
                 └─ email the owner with the lead details and deadline

Every hour  ──► sendOverdueReminders   one email per owner listing late follow-ups
Every day   ──► sendDailyDigest        new, open and overdue leads per owner, to the manager
~~~

## Sheets

| Sheet | Contents |
|---|---|
| Leads | Lead ID, created time, contact details, source, requirement, owner, status (dropdown), follow-up time, duplicate link |
| Team | name, email and an Active tick box; untick someone on leave and they stop receiving leads |
| Settings | last person assigned, manager's email, next lead number |

## Design choices

| Choice | Why |
|---|---|
| Business rules in Logic.gs with no Google calls | They can be unit-tested in Node and reused; Code.gs only reads and writes sheets and sends mail. |
| Script lock around form handling | Two enquiries arriving together cannot get the same lead ID or the same owner by mistake. |
| Round-robin pointer stored in the sheet | Survives restarts and can be reset by hand; inactive members are skipped. |
| Working-hours deadline | A lead that arrives at 18:30 on Saturday is due on Monday morning, not in the middle of the night. |
| Duplicates logged, not dropped | The repeat enquiry stays visible and goes back to the person already handling that customer. |

## Sample run

`examples/simulate_day.js` runs the real rules in `Logic.gs` over a week of made-up enquiries (some duplicates, some junk numbers, one team member on leave), with no Google account needed:

~~~bash
TZ=Asia/Kolkata node examples/simulate_day.js
~~~

~~~
Enquiries received      120
Invalid phone and email 2
Duplicates (30 days)    11
New leads assigned      107
Overdue follow-ups      43

Lead summary for Mon Dec 07 2026

Owner                 New (24h)  Open   Overdue
Rep 1                 5          15     15
Rep 2                 9          18     15
Rep 4                 5          14     13
~~~

Rep 3 is marked inactive, so round-robin skips them.

## Set it up

1. Create a Google Form with the questions **Name**, **Phone**, **Email**, **Source** and **Requirement**, and link it to a new spreadsheet.
2. In the spreadsheet open **Extensions > Apps Script**, and copy in Code.gs, Logic.gs and appsscript.json from src/ (or push them with clasp).
3. Run **setup** once and accept the permissions. It creates the Leads, Team and Settings sheets and the three triggers.
4. Put your real team in the Team sheet and the manager's email in Settings.

## Tests

The rules in Logic.gs are tested with Node's built-in test runner (no packages to install):

~~~bash
npm test
~~~

Covered: phone and email cleaning, the duplicate window, round-robin with inactive members, working-hours deadlines across a weekend, overdue detection and the daily digest. GitHub Actions runs them on every push.

## Layout

~~~
src/Code.gs            triggers, sheet reads and writes, emails
src/Logic.gs           pure business rules (tested)
src/appsscript.json    manifest: time zone, runtime, minimal permissions
tests/logic.test.js    unit tests
examples/simulate_day.js  the rules on a simulated week, no Google account needed
~~~

## License

MIT
