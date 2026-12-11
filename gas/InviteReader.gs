/**
 * MPNW Crew Hub: Invite reader
 *
 * Reads YOUR Gmail once a day (about 6 AM) and adds new bid invites to the Sales side of Crew Hub, under Bids > New.
 * Each office person runs their own copy in their own Google account, so nobody forwards anything.
 *
 * What it sends to Crew Hub for each invite: the project, the GC, address, bid due date and time, site walk,
 * whether it says prevailing wage, the bid package (like "099100: Painting"), and a link back to the email.
 * It NEVER sends logins, Project IDs or Security Keys from the email. It doesn't change, label or send any email.
 *
 * Set up (once, about 3 minutes):
 *   1. Go to https://script.new while signed in to the Google account that gets the bid invites.
 *   2. Delete what's there, paste this whole file, and name the project "Crew Hub invites".
 *   3. Paste your own Crew Hub link between the quotes on the HUB_LINK line below.
 *   4. Save, pick "setup" in the function box at the top, and press Run.
 *   5. Google asks for permission: Review permissions > pick your account > Advanced > Go to Crew Hub invites > Allow.
 *      (Google shows that warning for any script you write yourself.)
 * That's it. setup() looks back 30 days right away, then it runs on its own every morning.
 * To stop it: run "stop", or delete the project.
 */
var HUB_LINK = 'PASTE YOUR CREW HUB LINK HERE';

var HUB_URL = 'https://script.google.com/macros/s/AKfycbzRQFB4qJhUQYTF3RnGtOpEDu34yLZQbIOVEHfcun8w6d26X116Cysm-jiVbFsV4xJJ/exec';
// Emails that look like bid invites. Replies and your own sent mail are skipped.
var SEARCH = 'subject:("invitation to bid" OR "invite to bid" OR "bid invitation" OR "request for bid" OR "request for proposal" OR ITB) -in:sent -in:chats -subject:re';

function setup() {
  hubCode_();  // stops here with a clear message if the link wasn't pasted
  stop();
  ScriptApp.newTrigger('readInvites').timeBased().everyDays(1).atHour(6).create();
  var n = readInvites(30);
  Logger.log('All set. Found ' + n + ' new invite' + (n === 1 ? '' : 's') + ' in the last 30 days. It checks again every morning.');
}
function stop() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'readInvites') ScriptApp.deleteTrigger(t); });
}

// Checks the last few days (overlapping on purpose, so a missed morning is caught the next day).
function readInvites(days) {
  days = typeof days === 'number' ? days : 3;
  var code = hubCode_(), props = PropertiesService.getUserProperties(), done = JSON.parse(props.getProperty('sent') || '[]');
  var tz = Session.getScriptTimeZone(), today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd'), me = Session.getActiveUser().getEmail(), added = 0;
  var threads = GmailApp.search(SEARCH + ' newer_than:' + days + 'd', 0, 100);
  threads.forEach(function (th) {
    th.getMessages().forEach(function (m) {
      var id = m.getId(); if (done.indexOf(id) >= 0) return;
      var inv = parseInvite_(m.getSubject(), m.getPlainBody(), m.getFrom(), m.getDate(), tz);
      if (!inv || (inv.due && inv.due < today)) { done.push(id); return; }  // not an invite, or the bid date already passed
      inv.key = id;
      inv.mail = 'https://mail.google.com/mail/?authuser=' + encodeURIComponent(me) + '#all/' + th.getId();
      var res = post_({ u: code, action: 'invite', item: inv });
      if (res.ok) { done.push(id); if (res.added) added++; }
      else if (/link|Can edit/i.test(res.error || '')) throw new Error('Crew Hub said: ' + res.error + ' Check the HUB_LINK line.');
      else Logger.log('Skipped for now (' + (res.error || 'no answer') + '): ' + inv.name);
    });
  });
  props.setProperty('sent', JSON.stringify(done.slice(-400)));
  return added;
}

/* Reads one invite. PreconSuite emails (Westwood, Rotschy and others) have labeled lines:
     <GC name> / INVITATION TO BID / ... / Project: / Address: (next line is the city) / Bid Due: / Site Meeting:
   Other invites get what can be found: the project from the subject, the GC from the sender, any due date. */
function parseInvite_(subject, body, from, date, tz) {
  body = String(body || '').replace(/\r/g, '');
  var lines = body.split('\n').map(function (l) { return l.trim(); });
  var after = function (label) { for (var i = 0; i < lines.length; i++) { var m = lines[i].match(new RegExp('^' + label + '\\s*:\\s*(.*)$', 'i')); if (m) return { v: m[1].trim(), i: i }; } return null; };
  var fromName = (String(from).match(/^"?([^"<]+?)"?\s*</) || [])[1] || '', email = ((String(from).match(/<([^>]+)>/) || [])[1] || String(from)).trim().toLowerCase();
  var inv = { gc: '', from: fromName.trim(), email: email, phone: '', name: '', address: '', due: '', dueTime: '', walk: '', walkNote: '', pw: false, note: '',
    got: Utilities.formatDate(date || new Date(), tz, 'yyyy-MM-dd') };
  var p = after('Project');
  if (p && /INVITATION TO BID/i.test(body)) {  // PreconSuite
    inv.gc = lines.filter(String)[0] || '';
    inv.name = p.v;
    var a = after('Address');
    if (a) { var addr = [a.v], nx = lines[a.i + 1] || ''; if (nx && !/^[A-Za-z ]+:/.test(nx) && !/^-+$/.test(nx)) addr.push(nx); inv.address = addr.filter(String).join(', '); }
    var d = after('Bid Due') || after('Bids are due by'); if (d) { var dd = when_(d.v, tz); inv.due = dd.day; inv.dueTime = dd.time; }
    var w = after('Site Meeting') || after('Pre-?Bid Meeting') || after('Job Walk'); if (w) { var ww = when_(w.v, tz); inv.walk = ww.day; inv.walkNote = ww.time; }
    var pk = lines.filter(function (l) { return /^\d{4,6}\s*:\s*\S/.test(l); }); if (pk.length) inv.note = 'Bid package: ' + pk.slice(0, 3).join(', ');
    var ph = body.match(new RegExp('Phone:\\s*([\\d()\\-. ]{10,})\\s*\\n\\s*Email:\\s*' + email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
    if (ph) inv.phone = ph[1].trim();
  } else {
    inv.name = String(subject || '').replace(/^.*?(invitation to bid|invite to bid|bid invitation|request for bid|request for proposal|ITB)\s*[-:–]*\s*/i, '').replace(/^(response needed|reminder)\s*[-:–]*\s*/i, '').trim();
    var dom = (email.split('@')[1] || '').split('.')[0];
    if (dom && !/^(gmail|yahoo|outlook|hotmail|icloud|buildingconnected|procore|pipelinesuite|smartbidnet|isqft|constructconnect|planhub)$/i.test(dom)) inv.gc = dom.charAt(0).toUpperCase() + dom.slice(1);
    var dm = body.match(/(?:bids? (?:are )?due|due date)\s*(?:by|on)?\s*:?\s*([A-Za-z]+\.? \d{1,2},? \d{4}(?:,? (?:at )?\d{1,2}(?::\d{2})?\s*[AP]\.?M\.?)?)/i);
    if (dm) { var d2 = when_(dm[1], tz); inv.due = d2.day; inv.dueTime = d2.time; }
  }
  inv.name = inv.name.replace(/^\d{2}\.\d{2}\.\d{2}\s+/, '').replace(/:\s*all trades$/i, '').trim();  // Westwood puts the due date in front
  inv.pw = /prevailing wage|public works|davis[- ]bacon|certified payroll/i.test(body);
  if (!inv.name) return null;
  return inv;
}
// "January 12, 2027 11:00 AM" -> { day: "2027-01-12", time: "11 AM" }
function when_(s, tz) {
  s = String(s || '');
  var m = s.match(/([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})/), day = '';
  if (m) { var mo = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m[1].slice(0, 3).toLowerCase());
    if (mo >= 0) day = m[3] + '-' + ('0' + (mo + 1)).slice(-2) + '-' + ('0' + m[2]).slice(-2); }
  var t = s.match(/(\d{1,2})(?::(\d{2}))?\s*([AP])\.?M/i), time = '';
  if (t) time = +t[1] + (t[2] && t[2] !== '00' ? ':' + t[2] : '') + ' ' + t[3].toUpperCase() + 'M';
  return { day: day, time: time };
}
function hubCode_() {
  var s = String(HUB_LINK || '').trim(), m = s.match(/[?&#]u=([A-Za-z0-9_-]+)/);
  var code = m ? m[1] : (/^[A-Za-z0-9_-]{6,}$/.test(s) ? s : '');
  if (!code) throw new Error('Paste your Crew Hub link between the quotes on the HUB_LINK line, then save and run setup again.');
  return code;
}
function post_(body) {
  try {
    var r = UrlFetchApp.fetch(HUB_URL, { method: 'post', contentType: 'text/plain', payload: JSON.stringify(body), muteHttpExceptions: true, followRedirects: true });
    return JSON.parse(r.getContentText());
  } catch (e) { return { ok: false, error: 'Crew Hub did not answer' }; }
}
