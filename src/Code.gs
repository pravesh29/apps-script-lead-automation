/**
 * Lead capture and follow-up automation on Google Sheets.
 *
 * Flow: a Google Form response arrives -> it is cleaned and checked for
 * duplicates -> written to the Leads sheet -> assigned round-robin to the
 * next active team member -> the owner gets an email -> overdue follow-ups
 * trigger reminders -> the manager gets a daily summary.
 *
 * Run setup() once from the Apps Script editor to create the sheets and
 * triggers. All business rules live in Logic.gs.
 */

var CONFIG = {
  leadsSheet: 'Leads',
  teamSheet: 'Team',
  settingsSheet: 'Settings',
  duplicateWindowDays: 30,
  followUpHours: 2,
  timeZone: 'Asia/Kolkata'
};

var LEAD_HEADERS = ['Lead ID', 'Created at', 'Name', 'Phone', 'Email', 'Source', 'Requirement',
                    'Owner', 'Owner email', 'Status', 'Follow-up at', 'Duplicate of', 'Notes'];
var COL = {};
LEAD_HEADERS.forEach(function (h, i) { COL[h] = i + 1; });

/** One-time setup: sheets, headers, status dropdown and triggers. */
function setup() {
  var ss = SpreadsheetApp.getActive();
  var leads = ss.getSheetByName(CONFIG.leadsSheet) || ss.insertSheet(CONFIG.leadsSheet);
  if (leads.getLastRow() === 0) {
    leads.appendRow(LEAD_HEADERS);
    leads.setFrozenRows(1);
    leads.getRange(1, 1, 1, LEAD_HEADERS.length).setFontWeight('bold');
  }
  var statusRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(['New', 'Contacted', 'Site visit', 'Won', 'Lost', 'Duplicate'], true).build();
  leads.getRange(2, COL['Status'], leads.getMaxRows() - 1, 1).setDataValidation(statusRule);

  var team = ss.getSheetByName(CONFIG.teamSheet) || ss.insertSheet(CONFIG.teamSheet);
  if (team.getLastRow() === 0) {
    team.appendRow(['Name', 'Email', 'Active']);
    team.appendRow(['Sales Rep 1', 'rep1@example.com', true]);
    team.appendRow(['Sales Rep 2', 'rep2@example.com', true]);
  }
  var settings = ss.getSheetByName(CONFIG.settingsSheet) || ss.insertSheet(CONFIG.settingsSheet);
  if (settings.getLastRow() === 0) {
    settings.appendRow(['Key', 'Value']);
    settings.appendRow(['last_assigned', '']);
    settings.appendRow(['manager_email', 'manager@example.com']);
    settings.appendRow(['next_lead_number', 1]);
  }

  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('onLeadFormSubmit').forSpreadsheet(ss).onFormSubmit().create();
  ScriptApp.newTrigger('sendOverdueReminders').timeBased().everyHours(1).create();
  ScriptApp.newTrigger('sendDailyDigest').timeBased().atHour(9).everyDays(1).create();
}

/** Form trigger. Expects form questions: Name, Phone, Email, Source, Requirement. */
function onLeadFormSubmit(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);  // two forms submitted together must not get the same owner or ID
  try {
    var answers = e.namedValues;
    var lead = {
      createdAt: new Date(),
      name: first(answers['Name']).trim(),
      phone: normalisePhone(first(answers['Phone'])),
      email: normaliseEmail(first(answers['Email'])),
      source: first(answers['Source']) || 'Website',
      requirement: first(answers['Requirement'])
    };
    var sheet = SpreadsheetApp.getActive().getSheetByName(CONFIG.leadsSheet);
    var id = 'L-' + ('00000' + nextLeadNumber()).slice(-5);

    var dup = findDuplicate(lead, readLeads(sheet), CONFIG.duplicateWindowDays);
    if (dup) {
      sheet.appendRow([id, lead.createdAt, lead.name, lead.phone, lead.email, lead.source,
                       lead.requirement, dup.owner, dup.ownerEmail, 'Duplicate', '', dup.id,
                       'Same phone/email as ' + dup.id]);
      notify(dup.ownerEmail, 'Repeat enquiry from ' + lead.name,
             lead.name + ' enquired again (' + lead.source + '). Original lead: ' + dup.id);
      return;
    }

    var owner = nextAssignee(readTeam(), getSetting('last_assigned'));
    setSetting('last_assigned', owner.email);
    var due = followUpDue(lead.createdAt, CONFIG.followUpHours);
    sheet.appendRow([id, lead.createdAt, lead.name, lead.phone, lead.email, lead.source,
                     lead.requirement, owner.name, owner.email, 'New', due, '', '']);
    notify(owner.email, 'New lead ' + id + ': ' + lead.name,
           'Name: ' + lead.name + '\nPhone: ' + (lead.phone || 'not valid') +
           '\nEmail: ' + (lead.email || 'not given') + '\nSource: ' + lead.source +
           '\nRequirement: ' + lead.requirement +
           '\n\nPlease call by ' + Utilities.formatDate(due, CONFIG.timeZone, 'dd MMM, HH:mm') + '.');
  } finally {
    lock.releaseLock();
  }
}

/** Hourly: remind owners about open leads past their follow-up time. */
function sendOverdueReminders() {
  var sheet = SpreadsheetApp.getActive().getSheetByName(CONFIG.leadsSheet);
  var late = overdueLeads(readLeads(sheet), new Date());
  var byOwner = {};
  late.forEach(function (l) { (byOwner[l.ownerEmail] = byOwner[l.ownerEmail] || []).push(l); });
  Object.keys(byOwner).forEach(function (email) {
    var lines = byOwner[email].map(function (l) {
      return l.id + '  ' + l.name + '  (due ' +
             Utilities.formatDate(l.followUpAt, CONFIG.timeZone, 'dd MMM HH:mm') + ')';
    });
    notify(email, byOwner[email].length + ' overdue follow-up(s)', lines.join('\n'));
  });
}

/** Daily: per-owner summary to the manager. */
function sendDailyDigest() {
  var sheet = SpreadsheetApp.getActive().getSheetByName(CONFIG.leadsSheet);
  var now = new Date();
  var rows = buildDigest(readLeads(sheet), now);
  notify(getSetting('manager_email'), 'Daily lead summary', formatDigest(rows, now));
}

// --- sheet helpers -----------------------------------------------------------

function readLeads(sheet) {
  if (sheet.getLastRow() < 2) return [];
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, LEAD_HEADERS.length).getValues();
  return values.map(function (r) {
    return {
      id: r[COL['Lead ID'] - 1], createdAt: new Date(r[COL['Created at'] - 1]),
      name: r[COL['Name'] - 1], phone: String(r[COL['Phone'] - 1]), email: r[COL['Email'] - 1],
      owner: r[COL['Owner'] - 1], ownerEmail: r[COL['Owner email'] - 1],
      status: r[COL['Status'] - 1],
      followUpAt: r[COL['Follow-up at'] - 1] ? new Date(r[COL['Follow-up at'] - 1]) : null
    };
  });
}

function readTeam() {
  var sheet = SpreadsheetApp.getActive().getSheetByName(CONFIG.teamSheet);
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, 3).getValues().map(function (r) {
    return { name: r[0], email: r[1], active: r[2] === true };
  });
}

function settingsRange() {
  var sheet = SpreadsheetApp.getActive().getSheetByName(CONFIG.settingsSheet);
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, 2);
}

function getSetting(key) {
  var row = settingsRange().getValues().filter(function (r) { return r[0] === key; })[0];
  return row ? row[1] : '';
}

function setSetting(key, value) {
  var range = settingsRange();
  var values = range.getValues();
  for (var i = 0; i < values.length; i++) {
    if (values[i][0] === key) {
      range.getCell(i + 1, 2).setValue(value);
      return;
    }
  }
  range.getSheet().appendRow([key, value]);
}

function nextLeadNumber() {
  var n = Number(getSetting('next_lead_number')) || 1;
  setSetting('next_lead_number', n + 1);
  return n;
}

function notify(to, subject, body) {
  if (to) MailApp.sendEmail(to, subject, body);
}

function first(list) {
  return list && list.length ? String(list[0]) : '';
}
