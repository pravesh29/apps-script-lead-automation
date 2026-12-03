/**
 * Pure business rules: no Google services are used in this file, so every
 * function here can be unit-tested in Node (see tests/logic.test.js).
 */

/** Keep the last 10 digits of an Indian mobile number; '' if it is not valid. */
function normalisePhone(raw) {
  var digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.indexOf('91') === 0) digits = digits.slice(2);
  if (digits.length === 11 && digits.charAt(0) === '0') digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? digits : '';
}

function normaliseEmail(raw) {
  var email = String(raw || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '';
}

/**
 * Find an earlier lead with the same phone or email within the window.
 * existing: array of {id, phone, email, createdAt}
 */
function findDuplicate(lead, existing, windowDays) {
  var cutoff = lead.createdAt.getTime() - windowDays * 24 * 3600 * 1000;
  for (var i = existing.length - 1; i >= 0; i--) {
    var e = existing[i];
    if (e.createdAt.getTime() < cutoff) continue;
    if ((lead.phone && e.phone === lead.phone) || (lead.email && e.email === lead.email)) {
      return e;
    }
  }
  return null;
}

/**
 * Round-robin: the next active team member after the last one assigned.
 * team: array of {name, email, active}; lastAssigned: email or ''.
 */
function nextAssignee(team, lastAssigned) {
  var active = team.filter(function (m) { return m.active; });
  if (active.length === 0) throw new Error('No active team members to assign to');
  var emails = active.map(function (m) { return m.email; });
  var i = emails.indexOf(lastAssigned);
  return active[(i + 1) % active.length];
}

/**
 * When the first follow-up is due: N working hours after the lead arrives,
 * counting only 10:00-19:00, Monday to Saturday.
 */
function followUpDue(createdAt, hours, startHour, endHour) {
  startHour = startHour || 10;
  endHour = endHour || 19;
  var t = new Date(createdAt.getTime());
  var remaining = hours * 60;
  while (remaining > 0) {
    var isWorkday = t.getDay() !== 0;
    var minutes = t.getHours() * 60 + t.getMinutes();
    if (!isWorkday || minutes >= endHour * 60) {
      t.setDate(t.getDate() + 1);
      t.setHours(startHour, 0, 0, 0);
      continue;
    }
    if (minutes < startHour * 60) {
      t.setHours(startHour, 0, 0, 0);
      continue;
    }
    var step = Math.min(remaining, endHour * 60 - minutes);
    t = new Date(t.getTime() + step * 60 * 1000);
    remaining -= step;
  }
  return t;
}

/** Open leads whose follow-up time has passed. leads: array of {status, followUpAt, ...} */
function overdueLeads(leads, now) {
  return leads.filter(function (l) {
    return (l.status === 'New' || l.status === 'Contacted') && l.followUpAt && l.followUpAt < now;
  });
}

/** Per-owner counts for the daily summary email. */
function buildDigest(leads, now) {
  var dayAgo = now.getTime() - 24 * 3600 * 1000;
  var byOwner = {};
  leads.forEach(function (l) {
    var o = byOwner[l.owner] || (byOwner[l.owner] = { owner: l.owner, newToday: 0, open: 0, overdue: 0 });
    if (l.createdAt.getTime() >= dayAgo) o.newToday++;
    if (l.status === 'New' || l.status === 'Contacted') {
      o.open++;
      if (l.followUpAt && l.followUpAt < now) o.overdue++;
    }
  });
  return Object.keys(byOwner).sort().map(function (k) { return byOwner[k]; });
}

/** Plain-text table for the digest email. */
function formatDigest(rows, now) {
  var lines = ['Lead summary for ' + now.toDateString(), ''];
  lines.push(pad('Owner', 22) + pad('New (24h)', 11) + pad('Open', 7) + 'Overdue');
  rows.forEach(function (r) {
    lines.push(pad(r.owner, 22) + pad(String(r.newToday), 11) + pad(String(r.open), 7) + r.overdue);
  });
  return lines.join('\n');
}

function pad(text, width) {
  text = String(text);
  return text.length >= width ? text.slice(0, width - 1) + ' ' : text + new Array(width - text.length + 1).join(' ');
}

if (typeof module !== 'undefined') {
  module.exports = {
    normalisePhone: normalisePhone, normaliseEmail: normaliseEmail, findDuplicate: findDuplicate,
    nextAssignee: nextAssignee, followUpDue: followUpDue, overdueLeads: overdueLeads,
    buildDigest: buildDigest, formatDigest: formatDigest
  };
}
