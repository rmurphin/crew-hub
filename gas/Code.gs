/**
 * MPNW Crew Hub feed.
 *
 * This script lives inside the MPNW Crew Hub sheet and only reads that sheet.
 * The app asks for  <web app URL>?u=<link code>  and gets back the schedule and
 * job info for whoever owns that code. A wrong or deleted code gets nothing.
 *
 * Tabs it reads (row 1 = headers, any column order):
 *   Receipts  Date | Job | Amount | Card | Category | Where | Note | Entered by | Entered at
 *             Anyone can add receipts from the app. Crew members only ever get their own receipts back;
 *             job totals and everyone's receipts only go to people with Can edit.
 *             Vehicle | Odometer | Gallons are added by the app (only fuel receipts need the vehicle, its miles
 *             and gallons, for MPG). The columns are added automatically the first time.
 *   Vehicles  Vehicle | Plate | Year, make, model | Oil change every (mi) | Registration due | Insurance due | Starting miles | Active | Notes
 *   Service   Date | Vehicle | Odometer | Type | Cost | Shop | Note | Entered by | Entered at
 *             Both tabs are made and filled from the app (Labor > Vehicles) by people with Can edit.
 *   Crew      Name | Role | Link code | Personal link | Active | Can edit | Pay rate ($/hr)
 *             Pay rate is only ever sent to people with Can edit (for the Labor page). Set it from the app.
 *   Hours     Date | Job | Person | In | Out | Lunch (min) | Hours | Type | Rate | Cost | Note | Flag | Changed by | Changed at
 *             One row per sign-in, made the first time someone signs in from the app. Type is PW or Reg; Rate is saved
 *             when the row is made (the job's prevailing wage, or the person's pay rate) so later rate changes don't
 *             rewrite the past. Job can also be "Drive time" or "Shop" (paid, not a job). Flag "auto" = forgot to sign out, closed by autoSignOut(). Editors fix rows in the app.
 *             People with Can edit ticked can add, change and delete schedule rows from the app.
 *   Jobs      Job ID | Job name | GC | Address | Type | Status | Start date | Prevailing wage ($/hr) |
 *             Crew notes | Site contact | Phone | Email | Site access | App color
 *             App color is filled in automatically once per job (see jobColors_). Change it here if you ever want to.
 *   Scope     Job ID | Area | Scope | Product | Color | Sheen | Coats | Coverage | Qty
 *   Reports   Date | Job | Sent by | Sent at | Crew | Progress | What got done | Held up by | What happened | Need tomorrow
 *             Daily reports from the app, one per job per day. Anyone on that day's crew can send it; the sender or
 *             someone with Can edit can change it. Everyone signed in sees reports from the last 60 days.
 *             Progress lines read "Area › Scope: Started" or "...: Done", one per line.
 *   Pinned    Note | Posted by | Posted at   (row 2 only; empty Note = nothing pinned)
 *             The app shows the note at the top of everyone's Today page. People with Can edit set or clear it.
 *   Schedule  Date | Through (optional last day) | Job | Start | one checkbox column per person, headed with their first name | Notes
 *             (a typed "Crew" column of names also still works)
 *             A row with Through covers every Mon-Fri from Date to Through, except days marked off
 *             (a row with no job and a note, like "Thanksgiving, shop closed").
 * Job cells can be "P-03" or the picker's "P-03 · Cape Disappointment ...": only the ID is used.
 *   Punchlist For | Reminder | When | Added | Picked up
 *             Reminders for the Punchlist app (Claude Duet adds rows). See punchGet_ below.
 * Start here, Lists and Inbox are for people, not the app.
 *
 * Saving from the app: the app POSTs {u, action: add|update|delete, row, expect, item}. Only people
 * with Can edit get through, and an update or delete only happens if that row still holds the date
 * and job the app saw (so a sort or someone else's edit can't send it to the wrong row).
 * The same people can also add or change jobs ({action:'job'}) and scope lines ({action:'scope'}).
 * Job addresses are looked up once (Google Maps) so the app can show the forecast for each site.
 */

// Every save from the app (and every hand edit, through onEdit) clears this copy, so it can be kept a while.
// The 15-minute auto sign-out run rebuilds it, so opening the app almost never waits on a full rebuild.
var CACHE_SECONDS = 900;
var DONE = /^(complete|completed|done|closed|cancel)/i;
var VIEWER_ = /view[\s-]*only|viewer/i;  // Crew tab Role for a link that can look but not change anything

function doGet(e) {
  var code = String((e && e.parameter && e.parameter.u) || '').trim().toLowerCase();
  var out = { me: null };
  if (code && e.parameter.punch) return punchGet_(code);  // Punchlist app on someone's phone checks for reminders Claude Duet added
  if (code) {
    var data = shared_();
    var me = data.codes[code];
    if (me) {
      // A view-only link sees everything an editor sees; the app shows no edit buttons and save_() refuses its changes.
      var view = !!(data.viewers && data.viewers[me]), ed = !!data.editors[me] || view;
      out = { me: me, canEdit: ed, viewOnly: view, updated: data.updated, crew: data.crew, jobs: data.jobs, doneJobs: data.doneJobs || [], schedule: data.schedule, pinned: data.pinned || null, reports: data.reports || [], laborRules: data.laborRules };
      // Vehicles: everything for editors; the crew get the names and last odometer reading (for the receipt form).
      out.vehicles = ed ? (data.vehicles || []) : (data.vehicles || []).filter(function (v) { return v.active; }).map(function (v) { return { name: v.name, last: v.last, lastDate: v.lastDate, active: true }; });
      if (ed) out.service = data.service || [];
      if (ed) out.sales = sales_(true);  // Sales side: bids, GCs, people, proposal lines (office only)
      out.prefs = prefs_(me);  // this person's layout and pinned jobs (same on every computer)
      out.pushPub = PropertiesService.getScriptProperties().getProperty('pushPub') || '';  // sign-out reminder: the sender's public push key
      // Hours and pay: everything for editors, only their own last three weeks for everyone else. Nobody else's pay rate.
      if (ed) { out.hours = data.hours; out.pay = data.pay; out.reviews = reviews_(); out.pto = data.pto;
        out.ptoBal = {}; data.crew.forEach(function (c) { out.ptoBal[c.name] = ptoBal_(data.hours, data.pto, c.name, data.laborRules); }); }
      else { out.myPto = data.pto.filter(function (p) { return p.who === me; }); out.myPtoBal = ptoBal_(data.hours, data.pto, me, data.laborRules);
        var since3 = Utilities.formatDate(new Date(Date.now() - 21 * 864e5), SpreadsheetApp.getActive().getSpreadsheetTimeZone(), 'yyyy-MM-dd');
        out.myHours = data.hours.filter(function (h) { return h.who === me && h.date >= since3; }).map(function (h) { var c = {}; for (var k in h) c[k] = h[k]; delete c.rate; return c; }); }
      // Costs: everything for editors, only their own receipts for everyone else.
      if (ed) out.receipts = data.receipts;
      else out.myReceipts = data.receipts.filter(function (r) { return r.by === me; }).map(function (r) { var c = {}; for (var k in r) c[k] = r[k]; delete c.by; return c; });
    }
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  var res;
  var b = {};
  try { b = JSON.parse((e && e.postData && e.postData.contents) || '{}'); res = save_(b); }
  catch (err) { res = { ok: false, error: 'Could not save. Try again.' }; }
  // Sign-ins send in the background, so this phone isn't waiting: rebuild the shared copy now, and the
  // refresh that follows (on this phone and everyone else's) is served straight from it.
  if (res && res.ok && b.action === 'clock') { try { shared_(); } catch (err) { /* the next open rebuilds it */ } }
  return ContentService.createTextOutput(JSON.stringify(res)).setMimeType(ContentService.MimeType.JSON);
}

// Sign-ins and labor edits only need people, pay and jobs, so they skip the full rebuild (map lookups, scope,
// receipts, reports). That keeps a sign-in or a timesheet change to about a second.
var LABOR_ACTIONS = { prefs: 1, clock: 1, hours: 1, review: 1, weekrate: 1, pto: 1, push: 1, pushdue: 1, punch: 1, sales: 1, invite: 1 };
function laborData_(ss) {
  var codes = {}, editors = {}, crew = [], pay = {}, jobs = [], viewers = {};
  rows_(ss, 'Crew').forEach(function (r) {
    var name = txt_(r, 'name'); if (!name || !isTrue_(r.active)) return;
    var code0 = txt_(r, 'link code').toLowerCase();
    if (VIEWER_.test(txt_(r, 'role'))) { viewers[name] = true; if (code0) codes[code0] = name; return; }  // view-only link: not crew, can't edit
    crew.push({ name: name });
    var rate = Number(String(r['pay rate ($/hr)'] || '').replace(/[$,\s]/g, '')); if (rate > 0) pay[name] = Math.round(rate * 100) / 100;
    if (isTrue_(r['can edit'])) editors[name] = true;
    var code = txt_(r, 'link code').toLowerCase(); if (code) codes[code] = name;
  });
  rows_(ss, 'Jobs').forEach(function (r) {  // every job, finished ones too, so old hours can still be fixed
    var id = txt_(r, 'job id').toUpperCase(); if (!id) return;
    var rate = Number(r['prevailing wage ($/hr)']);
    jobs.push({ id: id, pw: rate > 0 ? { rate: Math.round(rate * 100) / 100 } : null, subs: subs_(r), address: txt_(r, 'address') });
  });
  return { codes: codes, editors: editors, viewers: viewers, crew: crew, pay: pay, jobs: jobs, hours: [] };
}
function save_(b) {
  var ss = SpreadsheetApp.getActive(), tz = ss.getSpreadsheetTimeZone();
  var data = LABOR_ACTIONS[b.action] ? laborData_(ss) : build_(), me = data.codes[String(b.u || '').trim().toLowerCase()];
  if (!me) return { ok: false, error: 'This link no longer works.' };
  if (data.viewers && data.viewers[me]) return b.action === 'prefs' ? savePrefs_(b, me) : { ok: false, error: 'This link is view only, so nothing can be changed here.' };
  if (b.action === 'rcpt') return saveReceipt_(b, data, me);  // anyone signed in can send receipts
  if (b.action === 'report') return saveReport_(b, data, me);  // anyone on that day's crew
  if (b.action === 'clock') return saveClock_(b, data, me);  // anyone, for themselves, today only
  if (b.action === 'pto') return savePto_(b, data, me);  // anyone asks for their own time off; editors approve
  if (b.action === 'push') return savePush_(b, me);  // anyone turns the sign-out reminder on or off on their phone
  if (b.action === 'punch') return punchGot_(b, me);  // Punchlist app saved these reminders; mark them picked up
  if (b.action === 'prefs') return savePrefs_(b, me);  // anyone: their own computer layout and pinned jobs, so every computer matches
  if (!data.editors[me]) return { ok: false, error: 'Only people with Can edit on the Crew tab can make this change.' };
  if (b.action === 'pushdue') return pushDue_(b);  // the 5 PM reminder sender asks who is still signed in
  if (b.action === 'sales') return saveSales_(b, me);  // Sales side: bids, GCs, people, proposal lines
  if (b.action === 'invite') return saveInvite_(b, me);  // a new bid invite from someone's Invite reader
  if (b.action === 'job' || b.action === 'scope') return saveJob_(b, data, me);
  if (b.action === 'pin') return savePin_(b, me);
  if (b.action === 'hours') return saveHours_(b, data, me);
  if (b.action === 'review') return saveReview_(b, data, me);
  if (b.action === 'weekrate') return saveWeekRate_(b, data, me);
  if (b.action === 'rates') return saveRates_(b, data, me);
  if (b.action === 'veh') return saveVehicle_(b, data, me);
  if (b.action === 'svc') return saveService_(b, data, me);
  var act = b.action, it = b.item || {}, isDay = /^\d{4}-\d{2}-\d{2}$/;
  if (['add', 'update', 'delete'].indexOf(act) < 0) return { ok: false, error: 'Unknown change.' };
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { ok: false, error: 'Someone else is saving. Try again in a moment.' };
  try {
    var sh = ss.getSheetByName('Schedule');
    var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim().toLowerCase(); });
    var col = function (h) { return head.indexOf(h); };
    var day = function (v) { return v instanceof Date ? Utilities.formatDate(v, tz, 'yyyy-MM-dd') : String(v || '').trim().slice(0, 10); };
    var jobId = function (v) { var m = String(v || '').match(/[A-Za-z]+-\d+/); return m ? m[0].toUpperCase() : ''; };
    var row = Number(b.row);
    if (act !== 'add') {
      if (!(row >= 2 && row <= sh.getLastRow())) return { ok: false, error: 'That row is gone. Pull down to refresh.' };
      var cur = sh.getRange(row, 1, 1, head.length).getValues()[0], ex = b.expect || {};
      if (day(cur[col('date')]) !== ex.date || jobId(cur[col('job')]) !== (ex.job || ''))
        return { ok: false, error: 'The schedule changed while you were editing. Pull down to refresh and try again.' };
    }
    var who = me.split(' ')[0], stamp = Utilities.formatDate(new Date(), tz, 'M/d h:mm a');
    if (act === 'delete') { sh.deleteRow(row); onEdit(); return { ok: true }; }

    // Check what the app sent before anything touches the sheet.
    if (!isDay.test(it.date || '')) return { ok: false, error: 'Pick a date.' };
    var job = null;
    if (it.job) { job = data.jobs.filter(function (j) { return j.id === it.job; })[0]; if (!job) return { ok: false, error: 'That job is not on the Jobs tab.' }; }
    var notes = String(it.notes || '').slice(0, 500).trim();
    if (!job && !notes) return { ok: false, error: 'Add a reason for the day off.' };
    var thru = job && isDay.test(it.thru || '') && it.thru > it.date ? it.thru : '';
    var names = data.crew.map(function (c) { return c.name; });
    var crew = (it.crew || []).filter(function (n) { return names.indexOf(n) >= 0; });
    if (job && !crew.length) return { ok: false, error: 'Tick at least one person.' };
    var start = job ? time_(it.start) : '';

    var vals = (act === 'update' ? sh.getRange(row, 1, 1, head.length).getValues()[0] : head.map(function () { return ''; })).slice();
    var put = function (h, v) { if (col(h) >= 0) vals[col(h)] = v; };
    var dateOf = function (k) { return new Date(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10)); };
    put('date', dateOf(it.date));
    put('through', thru ? dateOf(thru) : '');
    put('job', job ? job.id + ' · ' + job.name : '');
    put('start', start ? label12_(start) : '');
    put('notes', notes);
    data.crew.forEach(function (c) {  // checkbox columns headed with first or full name
      var i = col(c.name.toLowerCase()); if (i < 0) i = col(c.name.split(' ')[0].toLowerCase());
      if (i >= 0) vals[i] = !!job && crew.indexOf(c.name) >= 0;
    });
    if (col('crew') >= 0) vals[col('crew')] = job ? crew.join(', ') : '';
    if (act === 'add') row = firstEmpty_(sh);
    var range = sh.getRange(row, 1, 1, head.length);
    range.setValues([vals]);
    if (col('date') >= 0) sh.getRange(row, col('date') + 1).setNote((act === 'add' ? 'Added' : 'Changed') + ' in the app by ' + who + ', ' + stamp);
    sortSchedule();
    return { ok: true };
  } finally { lock.releaseLock(); }
}

/* Daily report, from the app: {action:'report', item:{job, date, crew[], progress[{area,scope,status}], notes, issues[], issueNote, need}}.
   One row per job per day. Makes the Reports tab the first time. */
var ISSUES = ['Weather', 'Waiting on GC', 'Other trades in the way', 'Site access', 'Short on material', 'Equipment', 'Injury or near miss'];
function saveReport_(b, data, me) {
  var ss = SpreadsheetApp.getActive(), tz = ss.getSpreadsheetTimeZone(), it = b.item || {}, editor = !!data.editors[me];
  var clip = function (v, n) { return String(v === undefined || v === null ? '' : v).replace(/\r/g, '').trim().slice(0, n || 1500); };
  var job = data.jobs.filter(function (j) { return j.id === it.job; })[0];
  if (!job) return { ok: false, error: 'That job is not on the Jobs tab anymore.' };
  var today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd'), week = Utilities.formatDate(new Date(Date.now() - 7 * 864e5), tz, 'yyyy-MM-dd');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(it.date || '') || it.date > today || it.date < week) return { ok: false, error: 'Reports can only be sent for the last week.' };
  var onCrew = data.schedule.some(function (s) { return s.job === job.id && s.date === it.date && s.crew.indexOf(me) >= 0; })
    || (data.hours || []).some(function (h) { return h.job === job.id && h.date === it.date && h.who === me; });  // signed in there, even if not scheduled
  if (!onCrew && !editor) return { ok: false, error: 'Only the crew on this job that day can send its report.' };
  var names = data.crew.map(function (c) { return c.name; });
  var crew = (it.crew || []).filter(function (n) { return names.indexOf(n) >= 0; });
  if (!crew.length) return { ok: false, error: 'Tick who was on site.' };
  var issues = (it.issues || []).filter(function (x) { return ISSUES.indexOf(x) >= 0; });
  var progress = (it.progress || []).filter(function (p) { return p && (p.status === 'done' || p.status === 'prog') && clip(p.scope, 200); }).slice(0, 60)
    .map(function (p) { return (clip(p.area, 120) ? clip(p.area, 120) + ' › ' : '') + clip(p.scope, 200) + ': ' + (p.status === 'done' ? 'Done' : 'Started'); }).join('\n');
  var notes = clip(it.notes), need = clip(it.need, 600), issueNote = clip(it.issueNote, 800);
  if (!notes && !progress) return { ok: false, error: 'Mark where you\'re at or write what got done.' };
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { ok: false, error: 'Someone else is saving. Try again in a moment.' };
  try {
    var sh = ss.getSheetByName('Reports'), H = ['Date', 'Job', 'Sent by', 'Sent at', 'Crew', 'Progress', 'What got done', 'Held up by', 'What happened', 'Need tomorrow'];
    if (!sh) {
      sh = ss.insertSheet('Reports');
      var hr = sh.getRange(1, 1, 1, H.length); hr.setValues([H]); hr.setFontWeight('bold');
      sh.setFrozenRows(1); [96, 220, 130, 140, 170, 280, 340, 170, 280, 240].forEach(function (w, i) { sh.setColumnWidth(i + 1, w); });
    }
    var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim().toLowerCase(); });
    var col = function (h) { return head.indexOf(h); };
    var was = (data.reports || []).filter(function (r) { return r.job === job.id && r.date === it.date; })[0], row;
    if (was) {
      if (was.by !== me && !editor) return { ok: false, error: was.by.split(' ')[0] + ' already sent today\'s report for this job.' };
      row = was.row;
      var cur = sh.getRange(row, 1, 1, head.length).getValues()[0];
      if (jobId(cur[col('job')]) !== job.id) return { ok: false, error: 'The Reports tab changed. Pull down to refresh and try again.' };
    } else row = firstEmpty_(sh, ['date', 'job']);
    var vals = head.map(function () { return ''; });
    var put = function (h, v) { if (col(h) >= 0) vals[col(h)] = v; };
    put('date', new Date(+it.date.slice(0, 4), +it.date.slice(5, 7) - 1, +it.date.slice(8, 10)));
    put('job', job.id + ' · ' + job.name); put('sent by', was ? was.by : me); put('sent at', new Date());
    put('crew', crew.map(function (n) { return n.split(' ')[0]; }).join(', ')); put('progress', progress); put('what got done', notes);
    put('held up by', issues.join(', ')); put('what happened', issueNote); put('need tomorrow', need);
    sh.getRange(row, 1, 1, head.length).setValues([vals]);
    sh.getRange(row, 1, 1, head.length).setWrap(true);
    if (was && was.by !== me) sh.getRange(row, 1).setNote('Changed in the app by ' + me.split(' ')[0] + ', ' + Utilities.formatDate(new Date(), tz, 'M/d h:mm a'));
    onEdit();
    return { ok: true };
  } finally { lock.releaseLock(); }
}
function jobId(v) { var m = String(v || '').match(/[A-Za-z]+-\d+/); return m ? m[0].toUpperCase() : ''; }

/* Pinned note, from the app: {action:'pin', text}. Empty text clears it. Makes the Pinned tab the first time. */
function savePin_(b, me) {
  var ss = SpreadsheetApp.getActive(), text = String(b.text || '').replace(/\r/g, '').trim().slice(0, 600);
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { ok: false, error: 'Someone else is saving. Try again in a moment.' };
  try {
    var sh = ss.getSheetByName('Pinned');
    if (!sh) {
      sh = ss.insertSheet('Pinned');
      var hr = sh.getRange(1, 1, 1, 3); hr.setValues([['Note', 'Posted by', 'Posted at']]); hr.setFontWeight('bold');
      sh.setFrozenRows(1); sh.setColumnWidth(1, 460); sh.setColumnWidth(2, 140); sh.setColumnWidth(3, 160);
    }
    sh.getRange(2, 1, 1, 3).setValues([[text, text ? me : '', text ? new Date() : '']]);
    sh.getRange(2, 1).setWrap(true);
    sh.getRange(2, 3).setNumberFormat('ddd m/d h:mm am/pm');
    onEdit();
    return { ok: true };
  } finally { lock.releaseLock(); }
}

/* Receipts: anyone can add; crew can change or delete only their own; editors can change any. */
function saveReceipt_(b, data, me) {
  var ss = SpreadsheetApp.getActive(), tz = ss.getSpreadsheetTimeZone(), it = b.item || {}, op = b.op, editor = !!data.editors[me];
  if (['add', 'update', 'delete'].indexOf(op) < 0) return { ok: false, error: 'Unknown change.' };
  var sh = ss.getSheetByName('Receipts');
  if (!sh) return { ok: false, error: 'The Receipts tab is missing from the sheet.' };
  var clip = function (v, n) { return String(v === undefined || v === null ? '' : v).trim().slice(0, n || 300); };
  var jobId = function (v) { var m = String(v || '').match(/[A-Za-z]+-\d+/); return m ? m[0].toUpperCase() : ''; };
  var today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { ok: false, error: 'Someone else is saving. Try again in a moment.' };
  try {
    var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim().toLowerCase(); });
    var col = function (h) { return head.indexOf(h); };
    var row = Number(b.row), cur = null;
    if (op !== 'add') {
      if (!(row >= 2 && row <= sh.getLastRow())) return { ok: false, error: 'That receipt is gone. Pull down to refresh.' };
      cur = sh.getRange(row, 1, 1, head.length).getValues()[0];
      var was = data.receipts.filter(function (r) { return r.row === row; })[0], ex = b.expect || {};
      if (!was || was.job !== ex.job || was.date !== ex.date || Math.abs(was.amount - Number(ex.amount)) > .005)
        return { ok: false, error: 'This receipt changed while you were editing. Pull down to refresh and try again.' };
      if (!editor && was.by !== me) return { ok: false, error: 'You can only change your own receipts.' };
    }
    if (op === 'delete') { sh.deleteRow(row); onEdit(); return { ok: true }; }

    var job = data.jobs.filter(function (j) { return j.id === it.job; })[0];
    if (!job) return { ok: false, error: 'Pick the job this receipt is for.' };
    var amt = Number(clip(it.amount, 20).replace(/[$,\s]/g, ''));
    if (!(amt > 0 && amt < 100000)) return { ok: false, error: 'Type the amount, like 64.20.' };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(it.date || '') || it.date > today) return { ok: false, error: 'Pick the date on the receipt.' };
    var card = ['Gas card', 'General card'].indexOf(it.card) >= 0 ? it.card : 'General card';
    var cat = ['Fuel', 'Materials', 'Food', 'Lodging', 'Equipment', 'Other'].indexOf(it.cat) >= 0 ? it.cat : 'Other';
    // Vehicle, odometer and gallons: only on Fuel receipts (needed on new ones once vehicles are set up).
    var vlist = (data.vehicles || []).filter(function (v) { return v.active; }), veh = null, mi = '', gal = '';
    if (cat === 'Fuel' && ((op === 'add' && vlist.length) || it.vehicle)) {
      veh = (data.vehicles || []).filter(function (v) { return v.name === it.vehicle; })[0];
      if (!veh) return { ok: false, error: 'Pick the vehicle.' };
      mi = Math.round(Number(String(it.miles || '').replace(/[,\s]/g, '')));
      if (!(mi > 0 && mi < 2000000)) return { ok: false, error: 'Type the odometer miles, like 84210.' };
      var prev = vehLast_(data, veh.name, it.date, op === 'update' ? row : 0);
      if (prev && mi < prev) return { ok: false, error: 'That is lower than the last reading for ' + veh.name + ' (' + prev.toLocaleString() + ' mi). Check the odometer.' };
      if (prev && mi > prev + 5000) return { ok: false, error: 'That is over 5,000 miles since the last reading for ' + veh.name + ' (' + prev.toLocaleString() + ' mi). Check the number.' };
      if (cat === 'Fuel') { gal = Math.round(Number(String(it.gallons || '').replace(/[,\s]/g, '')) * 1000) / 1000; if (!(gal > 0 && gal <= 150)) return { ok: false, error: 'Type the gallons from the receipt, like 18.4.' }; }
      head = needCols_(sh, head, ['Vehicle', 'Odometer', 'Gallons']);
    }
    var vals = op === 'update' ? cur.slice() : head.map(function () { return ''; });
    while (vals.length < head.length) vals.push('');
    var put = function (h, v) { if (col(h) >= 0) vals[col(h)] = v; };
    put('date', new Date(+it.date.slice(0, 4), +it.date.slice(5, 7) - 1, +it.date.slice(8, 10)));
    var sub = clip(it.sub, 40); if (sub && (job.subs || []).indexOf(sub) < 0 && !(cur && String(cur[col('job')]).indexOf('(' + sub + ')') >= 0)) sub = '';
    put('job', job.id + ' · ' + job.name + (sub ? ' (' + sub + ')' : '')); put('amount', Math.round(amt * 100) / 100); put('card', card); put('category', cat);
    put('where', clip(it.vendor, 120)); put('note', clip(it.notes, 300));
    if (veh) { put('vehicle', veh.name); put('odometer', mi); put('gallons', gal); }
    else if (cat !== 'Fuel') { put('vehicle', ''); put('odometer', ''); put('gallons', ''); }  // changed away from Fuel: no miles
    if (op === 'add') { put('entered by', editor && b.restore && it.by ? clip(it.by, 80) : me); put('entered at', new Date()); row = firstEmpty_(sh, ['date', 'job', 'amount']); }  // Undo after a delete keeps who entered it
    else if (cur[col('entered by')] !== me) sh.getRange(row, col('date') + 1).setNote('Changed in the app by ' + me.split(' ')[0] + ', ' + Utilities.formatDate(new Date(), tz, 'M/d h:mm a'));
    sh.getRange(row, 1, 1, head.length).setValues([vals]);
    // Keep miles and gallons showing as numbers (a new column can pick up the date format next to it).
    if (veh) { sh.getRange(row, col('odometer') + 1).setNumberFormat('#,##0'); sh.getRange(row, col('gallons') + 1).setNumberFormat('0.0##'); }
    onEdit();
    return { ok: true };
  } finally { lock.releaseLock(); }
}

/* Jobs and Scope tabs, from the app. Columns are found by header, so moving columns around is fine. */
function saveJob_(b, data, me) {
  var ss = SpreadsheetApp.getActive(), tz = ss.getSpreadsheetTimeZone(), it = b.item || {}, op = b.op;
  if (['add', 'update', 'delete'].indexOf(op) < 0) return { ok: false, error: 'Unknown change.' };
  var clip = function (v, n) { return String(v === undefined || v === null ? '' : v).trim().slice(0, n || 500); };
  var num = function (v) { v = clip(v, 30); return v !== '' && !isNaN(Number(v)) ? Number(v) : v; };
  var jobId = function (v) { var m = String(v || '').match(/[A-Za-z]+-\d+/); return m ? m[0].toUpperCase() : ''; };
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { ok: false, error: 'Someone else is saving. Try again in a moment.' };
  try {
    var sh = ss.getSheetByName(b.action === 'job' ? 'Jobs' : 'Scope');
    var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim().toLowerCase(); });
    var col = function (h) { return head.indexOf(h); };
    var row = Number(b.row), cur = null;
    if (op !== 'add') {
      if (!(row >= 2 && row <= sh.getLastRow())) return { ok: false, error: 'That row is gone. Pull down to refresh.' };
      cur = sh.getRange(row, 1, 1, head.length).getValues()[0];
      var ex = b.expect || {};
      var same = b.action === 'job' ? jobId(cur[col('job id')]) === ex.id
        : jobId(cur[col('job id')]) === ex.job && clip(cur[col('scope')]) === clip(ex.scope) && clip(cur[col('product')]) === clip(ex.product);
      if (!same) return { ok: false, error: 'This changed in the sheet while you were editing. Pull down to refresh and try again.' };
    }
    var stamp = 'by ' + me.split(' ')[0] + ', ' + Utilities.formatDate(new Date(), tz, 'M/d h:mm a');

    if (b.action === 'job') {
      if (op === 'delete') return { ok: false, error: 'Jobs aren\'t deleted from the app. Set the status to Complete instead.' };
      var id = op === 'add' ? clip(it.id, 20).toUpperCase() : jobId(cur[col('job id')]);
      if (op === 'add') {
        if (!/^[A-Z]+-\d+$/.test(id)) return { ok: false, error: 'Type the job number like it is in the tracker, for example P-21.' };
        var taken = sh.getRange(1, col('job id') + 1, sh.getLastRow(), 1).getValues().some(function (r) { return jobId(r[0]) === id; });
        if (taken) return { ok: false, error: id + ' is already on the Jobs tab.' };
      }
      if (!clip(it.name)) return { ok: false, error: 'Give the job a name.' };
      var status = ['Not Started', 'In Progress', 'Complete'].indexOf(it.status) >= 0 ? it.status : 'Not Started';
      var rate = clip(it.rate, 20), start = /^\d{4}-\d{2}-\d{2}$/.test(it.start || '') ? new Date(+it.start.slice(0, 4), +it.start.slice(5, 7) - 1, +it.start.slice(8, 10)) : '';
      if (rate !== '' && !(Number(rate) >= 0)) return { ok: false, error: 'Prevailing wage should be a number, like 55.64.' };
      var vals = op === 'update' ? cur.slice() : head.map(function () { return ''; });
      var put = function (h, v) { if (col(h) >= 0) vals[col(h)] = v; };
      put('job id', id); put('job name', clip(it.name, 200)); put('gc', clip(it.gc, 200)); put('address', clip(it.address, 300)); put('type', clip(it.type, 60));
      put('status', status); put('start date', start); put('prevailing wage ($/hr)', rate === '' ? '' : Math.round(Number(rate) * 100) / 100);
      put('crew notes', clip(it.crewNotes, 1000)); put('site contact', clip(it.contact)); put('phone', clip(it.phone, 200)); put('email', clip(it.email)); put('site access', clip(it.access, 1000));
      if ('subs' in it) {  // sub-jobs people pick when they sign in, like Regular / T&M
        if (col('sub-jobs') < 0) { sh.getRange(1, head.length + 1).setValue('Sub-jobs').setFontWeight('bold'); head.push('sub-jobs'); vals.push(''); }
        put('sub-jobs', String(it.subs || '').split(/\s*[,\n]\s*/).map(function (x) { return clip(x, 40); }).filter(String).slice(0, 12).join(', '));
      }
      if (op === 'add') row = firstEmpty_(sh, ['job id', 'job name']);
      sh.getRange(row, 1, 1, head.length).setValues([vals]);
      sh.getRange(row, col('job id') + 1).setNote((op === 'add' ? 'Added' : 'Changed') + ' in the app ' + stamp);
      onEdit();
      return { ok: true };
    }

    // Scope line
    if (op === 'delete') { sh.deleteRow(row); onEdit(); return { ok: true }; }
    var job = data.jobs.filter(function (j) { return j.id === (op === 'add' ? b.job : jobId(cur[col('job id')])); })[0];
    if (!job) return { ok: false, error: 'That job is not on the Jobs tab.' };
    if (!clip(it.scope) && !clip(it.product)) return { ok: false, error: 'Fill in the scope or the product.' };
    var line = op === 'update' ? cur.slice() : head.map(function () { return ''; });
    var set = function (h, v) { if (col(h) >= 0) line[col(h)] = v; };
    set('job id', job.id + ' · ' + job.name); set('area', clip(it.area, 100)); set('scope', clip(it.scope, 300)); set('product', clip(it.product, 200));
    set('color', clip(it.color, 100)); set('sheen', clip(it.sheen, 60)); set('coats', num(it.coats)); set('coverage', clip(it.sqft, 60)); set('qty', num(it.gallons));
    if (op === 'add') {
      // Goes in right after this job's last line in the same area (or its last line), so the tab stays grouped.
      var all = sh.getRange(1, 1, Math.max(sh.getLastRow(), 1), head.length).getValues(), afterArea = 0, afterJob = 0;
      for (var i = 1; i < all.length; i++) if (jobId(all[i][col('job id')]) === job.id) { afterJob = i + 1; if (clip(all[i][col('area')]).toLowerCase() === clip(it.area).toLowerCase()) afterArea = i + 1; }
      var after = afterArea || afterJob;
      if (after) { sh.insertRowAfter(after); row = after + 1; } else row = firstEmpty_(sh, ['job id', 'scope', 'product']);
    }
    sh.getRange(row, 1, 1, head.length).setValues([line]);
    sh.getRange(row, col('job id') + 1).setNote((op === 'add' ? 'Added' : 'Changed') + ' in the app ' + stamp);
    onEdit();
    return { ok: true };
  } finally { lock.releaseLock(); }
}

/* First Schedule row with no date, job or notes. The checkbox columns run to the bottom of the tab,
   so getLastRow() counts them as filled; this looks past them. */
function firstEmpty_(sh, keys) {
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim().toLowerCase(); });
  var cols = (keys || ['date', 'job', 'notes']).map(function (h) { return head.indexOf(h); }).filter(function (i) { return i >= 0; });
  var v = sh.getRange(1, 1, Math.max(sh.getLastRow(), 1), head.length).getValues();
  for (var i = 1; i < v.length; i++) if (cols.every(function (c) { return v[i][c] === '' || v[i][c] === null; })) return i + 1;
  if (v.length >= sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), 50);
  return v.length + 1;
}

/* "07:30" -> "7:30 AM", matching the Start dropdown */
function label12_(t) {
  var h = Number(t.slice(0, 2)), m = t.slice(3, 5);
  return ((h % 12) || 12) + ':' + m + ' ' + (h < 12 ? 'AM' : 'PM');
}

/* Latitude/longitude for a job address, looked up once and kept in the script's settings. */
function geo_(address, budget) {
  if (!address) return null;
  var props = PropertiesService.getScriptProperties(), key = 'geo|' + address.toLowerCase().slice(0, 200);
  var hit = props.getProperty(key);
  if (hit === null) {
    if (budget.left-- <= 0) return null;
    hit = 'none';
    try {
      var r = Maps.newGeocoder().setRegion('us').geocode(address);
      if (r && r.status === 'OK' && r.results.length) { var l = r.results[0].geometry.location; hit = l.lat.toFixed(3) + ',' + l.lng.toFixed(3); }
      props.setProperty(key, hit);
    } catch (err) { return null; }  // try again next time
  }
  return hit === 'none' ? null : hit.split(',').map(Number);
}

/* Edits made in the sheet reach phones within a minute. */
function onEdit() {
  PropertiesService.getScriptProperties().setProperty('updated', new Date().toISOString());
  CacheService.getScriptCache().remove('feed_n');
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Crew Hub')
    .addItem('Copy selected day to the next workday', 'copyDayForward')
    .addItem('Sort the schedule by date', 'sortSchedule')
    .addSeparator()
    .addItem('Make link codes for anyone missing one', 'makeLinkCodes')
    .addItem('Send changes to phones now', 'onEdit')
    .addItem('Turn on the auto sign-out (run once)', 'installLaborTriggers')
    .addItem('Add past sign-ins to the calendar (last 60 days)', 'calendarFromSignIns60')
    .addToUi();
}

/* Copies every row on the selected row's date to the next Mon-Fri day, without the notes,
   so only what's different needs changing. */
function copyDayForward() {
  var ss = SpreadsheetApp.getActive(), ui = SpreadsheetApp.getUi(), sh = ss.getSheetByName('Schedule');
  var cell = ss.getActiveRange();
  if (!cell || cell.getSheet().getName() !== 'Schedule' || cell.getRow() < 2) {
    ui.alert('Click any row of the day you want to copy on the Schedule tab, then run this again.');
    return;
  }
  var v = sh.getDataRange().getValues(), head = v[0].map(function (h) { return String(h).trim().toLowerCase(); });
  var di = head.indexOf('date'), ni = head.indexOf('notes'), ti = head.indexOf('through');
  var from = v[cell.getRow() - 1][di];
  if (!(from instanceof Date)) { ui.alert('That row has no date yet.'); return; }
  var key = function (d) { return d instanceof Date ? d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate() : ''; };
  var to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 1);
  while (to.getDay() === 0 || to.getDay() === 6) to.setDate(to.getDate() + 1);
  var rows = v.slice(1).filter(function (r) { return key(r[di]) === key(from); }).map(function (r) {
    var c = r.slice(); c[di] = to; if (ni >= 0) c[ni] = ''; if (ti >= 0) c[ti] = ''; return c;
  });
  var already = v.slice(1).some(function (r) { return key(r[di]) === key(to); });
  var label = Utilities.formatDate(to, ss.getSpreadsheetTimeZone(), 'EEE M/d');
  if (already && ui.alert(label + ' already has rows. Add these as well?', ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  var at = firstEmpty_(sh);
  if (at + rows.length - 1 > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), at + rows.length - 1 - sh.getMaxRows());
  sh.getRange(at, 1, rows.length, rows[0].length).setValues(rows);
  sortSchedule();
  ss.toast('Copied ' + rows.length + (rows.length === 1 ? ' job' : ' jobs') + ' to ' + label + '. Notes were left blank.', 'Crew Hub', 6);
}

function sortSchedule() {
  var sh = SpreadsheetApp.getActive().getSheetByName('Schedule');
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim().toLowerCase(); });
  var by = [{ column: head.indexOf('date') + 1, ascending: true }];
  if (head.indexOf('start') >= 0) by.push({ column: head.indexOf('start') + 1, ascending: true });
  if (sh.getLastRow() > 2) sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).sort(by);
  onEdit();
}

/* Fills an empty Link code cell for every crew row with a name.
   To cut off someone's old link: delete their code, then run this for a new one. */
function makeLinkCodes() {
  var sh = SpreadsheetApp.getActive().getSheetByName('Crew');
  var v = sh.getDataRange().getValues();
  var head = v[0].map(function (h) { return String(h).trim().toLowerCase(); });
  var ni = head.indexOf('name'), ci = head.indexOf('link code');
  var used = {};
  v.slice(1).forEach(function (r) { used[String(r[ci]).toLowerCase()] = true; });
  for (var i = 1; i < v.length; i++) {
    if (String(v[i][ni]).trim() && !String(v[i][ci]).trim()) {
      var c;
      do { c = newCode_(); } while (used[c]);
      used[c] = true;
      sh.getRange(i + 1, ci + 1).setValue(c);
    }
  }
  onEdit();
}

function newCode_() {
  // 10 characters from a random UUID: about a trillion possibilities.
  return Utilities.getUuid().replace(/-/g, '').slice(0, 10);
}

function shared_() {
  // Cached in pieces: one cache entry holds at most 100 KB, and receipts make the feed grow over time.
  var cache = CacheService.getScriptCache(), n = Number(cache.get('feed_n') || 0);
  if (n) {
    var parts = cache.getAll(Array.apply(null, Array(n)).map(function (_, i) { return 'feed_' + i; }));
    var json = ''; for (var i = 0; i < n; i++) { if (!parts['feed_' + i]) { json = null; break; } json += parts['feed_' + i]; }
    if (json) return JSON.parse(json);
  }
  var data = build_(), text = JSON.stringify(data), put = {}, size = 90000, count = Math.ceil(text.length / size);
  for (var j = 0; j < count; j++) put['feed_' + j] = text.slice(j * size, (j + 1) * size);
  put.feed_n = String(count);
  try { if (count <= 20) cache.putAll(put, CACHE_SECONDS); } catch (err) { /* still served, just not cached */ }
  return data;
}

function build_() {
  var ss = SpreadsheetApp.getActive();
  var tz = ss.getSpreadsheetTimeZone();
  var day = function (v) {
    if (v instanceof Date) return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
    var m = String(v || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? m[0] : '';
  };

  // Crew: active people with a name. Codes stay on the server.
  var codes = {}, crew = [], editors = {}, pay = {}, viewers = {};
  rows_(ss, 'Crew').forEach(function (r) {
    var name = txt_(r, 'name');
    if (!name || !isTrue_(r.active)) return;
    var code0 = txt_(r, 'link code').toLowerCase();
    if (VIEWER_.test(txt_(r, 'role'))) { viewers[name] = true; if (code0) codes[code0] = name; return; }  // view-only link: not crew, can't edit
    crew.push({ name: name, role: txt_(r, 'role') });
    var rate = Number(String(r['pay rate ($/hr)'] || '').replace(/[$,\s]/g, ''));
    if (rate > 0) pay[name] = Math.round(rate * 100) / 100;
    if (isTrue_(r['can edit'])) editors[name] = true;
    var code = txt_(r, 'link code').toLowerCase();
    if (code) codes[code] = name;
  });
  var jobId = function (v) { var m = String(v || '').match(/[A-Za-z]+-\d+/); return m ? m[0].toUpperCase() : ''; };
  var checked = function (r) {  // checkbox columns headed with a person's first or full name
    return crew.filter(function (c) {
      return r[c.name.toLowerCase()] === true || r[c.name.split(' ')[0].toLowerCase()] === true;
    }).map(function (c) { return c.name; });
  };
  var who = function (list) {
    return String(list || '').split(/\s*(?:,|&|\/|;|\+|\band\b)\s*/i).map(function (n) { return n.trim(); }).filter(String).map(function (n) {
      var full = crew.filter(function (c) { return c.name.toLowerCase() === n.toLowerCase(); })[0];
      if (full) return full.name;
      var first = crew.filter(function (c) { return c.name.split(' ')[0].toLowerCase() === n.toLowerCase(); });
      return first.length === 1 ? first[0].name : n;
    });
  };

  // Schedule: from two months back to twelve months out.
  var today = new Date(), from = day(new Date(today.getTime() - 60 * 864e5)), to = day(new Date(today.getTime() + 366 * 864e5));
  var schedule = [], rows = rows_(ss, 'Schedule'), off = {};
  var jobOf = function (r) { return jobId(r.job !== undefined ? r.job : r['job id']); };
  rows.forEach(function (r) { var d = day(r.date); if (d && !jobOf(r) && txt_(r, 'notes')) off[d] = true; });
  var days = function (a, b) {  // Mon-Fri keys from a to b, only the part inside that window
    if (a < from) a = from;
    if (b > to) b = to;
    var out = [], t = Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10)), end = Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10));
    for (; t <= end; t += 864e5) { var w = new Date(t).getUTCDay(); if (w !== 0 && w !== 6) out.push(new Date(t).toISOString().slice(0, 10)); }
    return out;
  };
  rows.forEach(function (r) {
    var d = day(r.date);
    if (!d) return;
    var job = jobOf(r), notes = txt_(r, 'notes'), thru = day(r.through);
    if (!job && !notes) return;
    var people = checked(r);
    who(r.crew).forEach(function (n) { if (people.indexOf(n) < 0) people.push(n); });
    var dates = job && thru > d ? days(d, thru).filter(function (k) { return !off[k]; }) : [d];
    dates.forEach(function (k) {
      if (k < from || k > to) return;
      schedule.push({ date: k, job: job, crew: job ? people : [], start: job ? time_(r._shown.start) : '', notes: notes,
                      row: r._row, from: d, thru: job && thru > d ? thru : '' });
    });
  });
  schedule.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.start < b.start ? -1 : a.start > b.start ? 1 : 0; });
  var onSchedule = {};
  schedule.forEach(function (s) { if (s.job) onSchedule[s.job] = true; });

  // Scope, grouped by job in sheet order.
  var scope = {};
  rows_(ss, 'Scope').forEach(function (r) {
    var id = jobId(r['job id'] !== undefined ? r['job id'] : r.job);
    if (!id) return;
    var s = { row: r._row, area: txt_(r, 'area'), scope: txt_(r, 'scope'), product: txt_(r, 'product'), color: txt_(r, 'color'), sheen: txt_(r, 'sheen'),
              coats: txt_(r, 'coats'), sqft: txt_(r, 'coverage'), gallons: txt_(r, 'qty') };
    if (!s.area && !s.scope && !s.product) return;
    (scope[id] = scope[id] || []).push(s);
  });

  // Jobs: everything not finished, plus any finished job still on the schedule.
  var jobs = [], doneJobs = [], budget = { left: 8 };  // at most 8 new address lookups per refresh
  rows_(ss, 'Jobs').forEach(function (r) {
    var id = txt_(r, 'job id').toUpperCase(), name = txt_(r, 'job name');
    if (!id || !name) return;
    var status = txt_(r, 'status');
    var rate = Number(r['prevailing wage ($/hr)']);
    // Finished jobs still get a name, so old hours and payroll reports show the job, not its number.
    if (DONE.test(status) && !onSchedule[id]) {
      var dc = txt_(r, 'app color').toLowerCase();
      doneJobs.push({ id: id, name: name, gc: txt_(r, 'gc'), address: txt_(r, 'address'), status: 'Complete', done: true,
                      color: /^#[0-9a-f]{6}$/.test(dc) ? dc : '', pw: rate > 0 ? { rate: Math.round(rate * 100) / 100 } : null, subs: subs_(r) });
      return;
    }
    if (/progress/i.test(status)) status = 'In Progress';
    var site = {};
    [['contact', 'site contact'], ['phone', 'phone'], ['email', 'email'], ['access', 'site access']].forEach(function (p) {
      var v = txt_(r, p[1]); if (v) site[p[0]] = v;
    });
    var jc = txt_(r, 'app color').toLowerCase();
    jobs.push({ color: /^#[0-9a-f]{6}$/.test(jc) ? jc : '', id: id, row: r._row, name: name, gc: txt_(r, 'gc'), address: txt_(r, 'address'), type: txt_(r, 'type'), status: status || 'Not Started',
                start: day(r['start date']), pw: rate > 0 ? { rate: Math.round(rate * 100) / 100 } : null, subs: subs_(r),
                crewNotes: txt_(r, 'crew notes'), site: site, scope: scope[id] || [], geo: geo_(txt_(r, 'address'), budget) });
  });

  jobColors_(ss, jobs, schedule);
  var updated = PropertiesService.getScriptProperties().getProperty('updated');
  // Receipts from the last 400 days.
  var receipts = [], since = Utilities.formatDate(new Date(Date.now() - 400 * 864e5), tz, 'yyyy-MM-dd');
  rows_(ss, 'Receipts').forEach(function (r) {
    var id = jobId(r.job), d = day(r.date), amt = Number(String(r.amount).replace(/[$,\s]/g, ''));
    if (!id || !d || d < since || !(amt > 0)) return;
    var rsub = (String(r.job || '').match(/\(([^)]+)\)\s*$/) || [])[1] || '';  // "P-21 · Lacamas Tech (Koda Fitness)": the part of the job
    receipts.push({ row: r._row, date: d, job: id, sub: rsub.trim(), amount: Math.round(amt * 100) / 100, card: txt_(r, 'card'), cat: txt_(r, 'category'),
                    vendor: txt_(r, 'where'), notes: txt_(r, 'note'), by: txt_(r, 'entered by'),
                    vehicle: txt_(r, 'vehicle'), miles: num_(r.odometer), gallons: num_(r.gallons) });
  });
  var vs = vehicles_(ss, day, receipts);
  // Pinned note: row 2 of the Pinned tab. An empty note means nothing is pinned.
  var pinned = null, pr = rows_(ss, 'Pinned')[0];
  if (pr && txt_(pr, 'note')) pinned = { text: txt_(pr, 'note'), by: txt_(pr, 'posted by'), at: pr['posted at'] instanceof Date ? pr['posted at'].toISOString() : '' };
  // Daily reports from the last 60 days.
  var reports = [], rsince = Utilities.formatDate(new Date(Date.now() - 60 * 864e5), tz, 'yyyy-MM-dd');
  rows_(ss, 'Reports').forEach(function (r) {
    var id = jobId(r.job), d = day(r.date);
    if (!id || !d || d < rsince) return;
    var list = function (k) { return txt_(r, k).split(/\s*,\s*/).filter(String); };
    var progress = txt_(r, 'progress').split(/\n+/).map(function (l) {
      var m = l.match(/^(.*?)\s*›\s*(.*?):\s*(Started|Done)\s*$/i) || l.match(/^()(.*?):\s*(Started|Done)\s*$/i);
      return m ? { area: m[1].trim(), scope: m[2].trim(), status: /done/i.test(m[3]) ? 'done' : 'prog' } : null;
    }).filter(Boolean);
    reports.push({ row: r._row, job: id, date: d, by: txt_(r, 'sent by'), at: r['sent at'] instanceof Date ? r['sent at'].toISOString() : '',
                   crew: list('crew').map(function (n) { var c = crew.filter(function (x) { return x.name.split(' ')[0].toLowerCase() === n.toLowerCase() || x.name.toLowerCase() === n.toLowerCase(); })[0]; return c ? c.name : n; }),
                   progress: progress, notes: txt_(r, 'what got done'), issues: list('held up by'), issueNote: txt_(r, 'what happened'), need: txt_(r, 'need tomorrow') });
  });
  var hours = hours_(ss);
  autoStart_(ss, jobs, hours, receipts, tz);
  return { codes: codes, editors: editors, viewers: viewers, crew: crew, jobs: jobs, doneJobs: doneJobs, schedule: schedule, receipts: receipts, pinned: pinned, reports: reports, updated: updated || null,
           pay: pay, hours: hours, pto: pto_(ss), laborRules: laborRules_(), vehicles: vs.vehicles, service: vs.service };
}

// A job that has any cost on it (hours, a receipt, or a bill on the Costs tab) has started. Jobs still marked
// Not Started (or blank) are switched to In Progress, on the Jobs tab too. Finished jobs are never touched.
function autoStart_(ss, jobs, hours, receipts, tz) {
  var used = {};
  hours.forEach(function (h) { used[h.job] = 1; });
  receipts.forEach(function (r) { used[r.job] = 1; });
  try { costs_(ss, tz).forEach(function (c) { if (c.job) used[c.job] = 1; }); } catch (err) { /* no Costs tab yet */ }
  var todo = jobs.filter(function (j) { return used[j.id] && /^(not started)?$/i.test(String(j.status || '').trim()); });
  if (!todo.length) return;
  var sh = ss.getSheetByName('Jobs'), c = salesHead_(sh).indexOf('status') + 1;
  todo.forEach(function (j) { j.status = 'In Progress'; if (c && j.row) { try { sh.getRange(j.row, c).setValue('In Progress'); } catch (err) { /* shown in the app anyway */ } } });
}

/* Rows as objects keyed by lowercase header. r._shown holds what the cell displays (used for times). */
function rows_(ss, name) {
  var sh = ss.getSheetByName(name);
  if (!sh || sh.getLastRow() < 2) return [];
  var range = sh.getDataRange(), v = range.getValues(), shown = range.getDisplayValues();
  var head = v[0].map(function (h) { return String(h).trim().toLowerCase(); });
  return v.slice(1).map(function (row, i) {
    var o = { _shown: {}, _row: i + 2 };
    head.forEach(function (h, j) { if (h) { o[h] = row[j]; o._shown[h] = shown[i + 1][j]; } });
    return o;
  });
}

function txt_(r, key) {
  var v = r[key];
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return r._shown[key] || '';
  return String(v).trim();
}

function subs_(r) { return txt_(r, 'sub-jobs').split(/\s*[,\n]\s*/).map(function (x) { return x.slice(0, 40); }).filter(String).slice(0, 12); }
function isTrue_(v) { return v === true || /^(true|yes|y|x|1)$/i.test(String(v).trim()); }

/* "7", "7:30", "7:30 AM", "0730" or a time cell -> "07:30" */
function time_(s) {
  var m = String(s || '').trim().match(/^(\d{1,2})(?::?(\d{2}))?\s*(a|p)?\.?m?\.?$/i);
  if (!m) return '';
  var h = Number(m[1]), min = m[2] ? Number(m[2]) : 0, ap = (m[3] || '').toLowerCase();
  if (ap === 'p' && h < 12) h += 12;
  if (ap === 'a' && h === 12) h = 0;
  if (h > 23 || min > 59) return '';
  return (h < 10 ? '0' : '') + h + ':' + (min < 10 ? '0' : '') + min;
}


/* ---------- Hours: sign in and out from the app, and the Labor page's edits ---------- */
// Hours from the last 400 days. Saves read this again inside the lock, so row numbers are never stale.
function hours_(ss) {
  var tz = ss.getSpreadsheetTimeZone(), hours = [], hsince = Utilities.formatDate(new Date(Date.now() - 400 * 864e5), tz, 'yyyy-MM-dd');
  rows_(ss, 'Hours').forEach(function (r) {
    var id = hoursJob_(r.job), d = r.date instanceof Date ? Utilities.formatDate(r.date, tz, 'yyyy-MM-dd') : (String(r.date || '').trim().match(/^\d{4}-\d{2}-\d{2}/) || [''])[0], who = txt_(r, 'person');
    if (!id || !d || !who || d < hsince) return;
    hours.push({ row: r._row, date: d, job: id, who: who, in: time_(r._shown['in'] || r['in']), out: time_(r._shown.out || r.out), lunch: Number(r['lunch (min)']) || 0,
                 type: /^pw|prevail/i.test(txt_(r, 'type')) ? 'PW' : 'Reg', rate: Number(r.rate) || 0, note: txt_(r, 'note'), flag: txt_(r, 'flag').toLowerCase(), sub: txt_(r, 'sub-job'), wt: wt_(txt_(r, 'work type')), st: st_(txt_(r, 'state')), src: /connecteam/i.test(txt_(r, 'changed by')) ? 'ct' : '' });
  });
  return hours;
}
var HOURS_HEAD = ['Date', 'Job', 'Person', 'In', 'Out', 'Lunch (min)', 'Hours', 'Type', 'Rate', 'Cost', 'Note', 'Flag', 'Changed by', 'Changed at', 'Sub-job', 'Work type', 'State'];
var LABOR_RULES = { ot: true, lunch: 30, lunchOver: 5, close: '19:00', burden: 0, shopSubs: ['Shop work', 'Office work', 'Social media'], ptoCarry: 40, salary: ['Paul Murphin'] };
function laborRules_() {
  var saved = PropertiesService.getScriptProperties().getProperty('laborRules'), r = {};
  for (var k in LABOR_RULES) r[k] = LABOR_RULES[k];
  try { var x = JSON.parse(saved || '{}'); for (var k2 in x) if (k2 in r) r[k2] = x[k2]; } catch (e) {}
  return r;
}
function hoursSheet_(ss) {
  var sh = ss.getSheetByName('Hours');
  if (!sh) {
    sh = ss.insertSheet('Hours');
    sh.getRange(1, 1, 1, HOURS_HEAD.length).setValues([HOURS_HEAD]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange('A:A').setNumberFormat('ddd m/d/yyyy'); sh.getRange('D:E').setNumberFormat('@'); sh.getRange('I:J').setNumberFormat('$#,##0.00'); sh.getRange('G:G').setNumberFormat('0.00');
  }
  var head = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0].map(function (h) { return String(h).trim().toLowerCase(); });
  ['Sub-job', 'Work type', 'State'].forEach(function (k) {  // added later: sub-jobs, then Interior/Exterior and state on every line
    if (head.indexOf(k.toLowerCase()) < 0) { sh.getRange(1, head.length + 1).setValue(k).setFontWeight('bold'); head.push(k.toLowerCase()); }
  });
  return sh;
}
function mins_(t) { var m = String(t || '').match(/^(\d{1,2}):(\d{2})$/); return m ? Number(m[1]) * 60 + Number(m[2]) : -1; }
function hoursRow_(e, head, me) {
  var span = e.out ? mins_(e.out) - mins_(e.in) : 0, h = e.out ? Math.max(0, span - (e.lunch || 0)) / 60 : '';
  var vals = head.map(function () { return ''; }), put = function (k, v) { var i = head.indexOf(k); if (i >= 0) vals[i] = v; };
  var p = e.date.split('-');
  put('date', new Date(+p[0], +p[1] - 1, +p[2])); put('job', NONJOB[e.job] || e.job); put('person', e.who); put('in', e['in']); put('out', e.out || '');
  put('lunch (min)', e.out ? (e.lunch || 0) : ''); put('hours', h === '' ? '' : Math.round(h * 100) / 100); put('type', e.type === 'PW' ? 'PW' : 'Reg');
  put('rate', e.rate || 0); put('cost', h === '' ? '' : Math.round(h * (e.rate || 0) * 100) / 100); put('note', e.note || ''); put('flag', e.flag || ''); put('sub-job', e.sub || ''); put('work type', NOWT_[e.job] ? '' : (e.wt || '')); put('state', e.st || '');
  put('changed by', me); put('changed at', new Date());
  return vals;
}
// Drive time and Shop are paid time that isn't a job. Saved in the Hours tab's Job column as DRIVE or SHOP.
// NEW: someone signed in to a job that isn't on the Jobs tab yet. The name they typed is kept in Sub-job until an editor matches it.
var NONJOB = { DRIVE: 'Drive time', SHOP: 'Shop', NEW: 'Job not listed' };
// Every job line is Interior or Exterior (the accountant needs it, like the state). Drive time and Shop have none.
var NOWT_ = { DRIVE: 1, SHOP: 1 };
function wt_(v) { var t = String(v || '').trim(); return /^int/i.test(t) ? 'Interior' : /^ext/i.test(t) ? 'Exterior' : ''; }
function st_(v) { var t = String(v || '').trim().toUpperCase(); return /^[A-Z]{2}$/.test(t) ? t : ''; }
function jobState_(data, id) {
  var j = data.jobs.filter(function (x) { return x.id === id; })[0], a = j ? String(j.address || '') : '';
  var m = a.match(/,\s*([A-Za-z]{2})\b(?:\s+\d{5})?\s*$/);
  return m ? m[1].toUpperCase() : 'WA';
}
function hoursJob_(v) { var t = String(v || '').trim(); if (/^drive/i.test(t)) return 'DRIVE'; if (/^shop/i.test(t)) return 'SHOP'; if (/^(job )?not listed|^new job/i.test(t)) return 'NEW'; return jobId(t); }
function subsOf_(data, id, rules) {
  if (id === 'SHOP') return (rules || laborRules_()).shopSubs || [];
  var j = data.jobs.filter(function (x) { return x.id === id; })[0];
  return j && j.subs ? j.subs : [];
}
function isJob_(data, id) { return !!NONJOB[id] || data.jobs.some(function (j) { return j.id === id; }); }
function rateFor_(data, who, job) {
  var j = data.jobs.filter(function (x) { return x.id === job; })[0];
  return j && j.pw ? { type: 'PW', rate: j.pw.rate } : { type: 'Reg', rate: data.pay[who] || 0 };
}
// Lunch is once per person per day (like Connecteam's unpaid break): when the day's time on the clock passes the
// threshold and no lunch has been taken out yet that day, it comes out of the entry being closed.
function closeOut_(e, t, rules, all) {
  e.out = t; e.lunch = 0;
  var day = (all || []).filter(function (h) { return h.who === e.who && h.date === e.date && h.out && h !== e && h.row !== e.row; });
  var span = mins_(t) - mins_(e['in']) + day.reduce(function (n, h) { return n + mins_(h.out) - mins_(h['in']); }, 0);
  if (span > rules.lunchOver * 60 && !day.some(function (h) { return h.lunch > 0; })) e.lunch = rules.lunch;
  return e;
}

/* Overtime off: nobody goes past 40 hrs in a Mon-Sun week. capAt_ is the time an open entry reaches 40
   (the day's lunch comes out first when it applies), or '' when that's after midnight. Same math as the app. */
function mondayOf_(ymd) { var p = ymd.split('-'), d = new Date(+p[0], +p[1] - 1, +p[2]); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function addDays_(ymd, n) { var p = ymd.split('-'), d = new Date(+p[0], +p[1] - 1, +p[2] + n); return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function workedM_(h) { return h.out ? Math.max(0, mins_(h.out) - mins_(h['in']) - (Number(h.lunch) || 0)) : 0; }
function weekM_(hours, who, ymd, skip) {
  var w = mondayOf_(ymd), end = addDays_(w, 6);
  return hours.reduce(function (n, h) { return n + (h !== skip && h.who === who && h.out && h.date >= w && h.date <= end ? workedM_(h) : 0); }, 0);
}
function capAt_(e, hours, rules) {
  if (rules.ot) return '';
  var left = 2400 - weekM_(hours, e.who, e.date, e);
  if (left <= 0) return e['in'];
  var day = hours.filter(function (h) { return h !== e && h.who === e.who && h.date === e.date && h.out; });
  var m = mins_(e['in']) + left, span = day.reduce(function (n, h) { return n + mins_(h.out) - mins_(h['in']); }, 0);
  if (!day.some(function (h) { return h.lunch > 0; }) && span + left > rules.lunchOver * 60) m += rules.lunch;
  if (m >= 1440) return '';
  var hh = Math.floor(m / 60), mm = Math.round(m % 60);
  return (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
}
// Close an open entry at t, or at the 40-hour mark if overtime is off and t is past it.
function shut_(e, t, rules, hours) {
  var cap = capAt_(e, hours, rules);
  if (cap && t > cap) { closeOut_(e, cap, rules, hours); e.flag = 'cap40'; } else closeOut_(e, t, rules, hours);
  return e;
}

/* {action:'clock', op:'in'|'out', job, date, time}: a person signs themselves in or out, today only
   (or, with q, at the time a phone with no signal saved it).
   Signing in while already in on another job signs them out of that one first. */
function saveClock_(b, data, me) {
  var ss = SpreadsheetApp.getActive(), tz = ss.getSpreadsheetTimeZone(), today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var now = Utilities.formatDate(new Date(), tz, 'HH:mm'), rules = laborRules_();  // the server's clock, not the phone's
  // Saved on the phone with no signal (q): it counts on the day and at the time it was tapped, up to 2 days back.
  // The phone resends until it hears back, so a repeat of something already saved is answered ok and not saved twice.
  var day = today, q = !!b.q && /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') && /^\d{2}:\d{2}$/.test(b.tap || '') && b.date <= today && b.date >= addDays_(today, -2);
  if (q) { day = b.date; if (day < today || b.tap < now) now = b.tap; }
  var job = NONJOB[b.job] ? { id: b.job } : data.jobs.filter(function (j) { return j.id === b.job; })[0];
  if (b.op === 'in' && !job) return { ok: false, error: 'That job is not on the Jobs tab.' };
  var subs = b.op === 'in' ? subsOf_(data, job.id, rules) : [], sub = subs.indexOf(String(b.sub || '')) >= 0 ? String(b.sub) : '';
  if (subs.length && !sub) return { ok: false, error: 'Pick which part of the job you are on.' };
  var wt = b.op === 'in' && !NOWT_[job.id] ? wt_(b.wt) : '', st = b.op === 'in' ? (st_(b.st) || jobState_(data, job.id)) : '';
  if (b.op === 'in' && !NOWT_[job.id] && !wt) return { ok: false, error: 'Pick Interior or Exterior. (If you don\'t see it, pull down to refresh the app.)' };
  if (b.op === 'in' && job.id === 'NEW') { sub = String(b.sub || '').replace(/\s+/g, ' ').trim().slice(0, 60); if (sub.length < 2) return { ok: false, error: 'Type the name of the job you are at.' }; }
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { ok: false, busy: true, error: 'Someone else is saving. Try again in a moment.' };
  // The reply carries the person's lines for today (and any row that was removed) so the app updates without a reload.
  var mineToday = function (extra) { var l = data.hours.filter(function (h) { return h.who === me && h.date === today; }); if (extra) l.push(extra); return l.map(function (h) { var c = {}; for (var k in h) c[k] = h[k]; if (!data.editors[me]) delete c.rate; return c; }); };
  try {
    var sh = hoursSheet_(ss), head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim().toLowerCase(); });
    data.hours = hours_(ss);
    var removed = 0;
    var open = data.hours.filter(function (h) { return h.who === me && !h.out && h.date === day; })[0];
    if (b.op === 'out') {
      if (!open && q) {  // a saved sign-out: already sent, or the 7 PM auto sign-out closed it first
        var last = data.hours.filter(function (h) { return h.who === me && h.date === day && h.out && mins_(h['in']) < mins_(now); }).sort(function (x, y) { return mins_(y['in']) - mins_(x['in']); })[0];
        if (last && last.out === now) return { ok: true, entry: last, today: mineToday() };
        if (last && last.flag === 'auto') { last.flag = ''; shut_(last, now, rules, data.hours); sh.getRange(last.row, 1, 1, head.length).setValues([hoursRow_(last, head, me)]); onEdit(); return { ok: true, entry: last, today: mineToday() }; }
      }
      if (!open) return { ok: false, error: 'You are not signed in.' };
      if (mins_(now) <= mins_(open['in'])) { sh.deleteRow(open.row); data.hours = data.hours.filter(function (h) { return h !== open; }); onEdit(); return { ok: true, removed: open.row, today: mineToday() }; }  // signed in and out in the same minute: a mis-tap, so no empty row
      shut_(open, now, rules, data.hours); sh.getRange(open.row, 1, 1, head.length).setValues([hoursRow_(open, head, me)]);
      onEdit(); return { ok: true, entry: open, today: mineToday() };
    }
    // Forgot to tap at the start: the person can set an earlier time today. It's kept, and flagged so the office sees it.
    var at = now, flag = '';
    if (/^\d{2}:\d{2}$/.test(b.at || '') && b.at < now) {
      if (b.at < '04:00' || (open && b.at < open['in'])) return { ok: false, error: 'That time is too early. Pick a later one.' };
      at = b.at; flag = 'set:' + now;
    }
    if (q && data.hours.some(function (h) { return h.who === me && h.date === day && h['in'] === at && h.job === job.id; })) return { ok: true, today: mineToday() };  // sent twice
    if (open && mins_(at) <= mins_(open['in'])) { sh.deleteRow(open.row); removed = open.row; data.hours = data.hours.filter(function (h) { return h !== open; }); open = null; }  // switched in the same minute: drop the empty row
    if (open) { shut_(open, at, rules, data.hours); sh.getRange(open.row, 1, 1, head.length).setValues([hoursRow_(open, head, me)]); }
    if (!rules.ot && weekM_(data.hours, me, day) >= 2400) {
      if (open) onEdit();
      return { ok: false, error: "You've reached 40 hrs this week and overtime is off. Talk to the office." };
    }
    var r = rateFor_(data, me, job.id), e = { date: day, job: job.id, who: me, 'in': at, out: '', lunch: 0, type: r.type, rate: r.rate, note: String(b.note || '').slice(0, 200), flag: flag, sub: sub, wt: wt, st: st };
    sh.appendRow(hoursRow_(e, head, me)); e.row = sh.getLastRow();
    onEdit(); return { ok: true, entry: e, removed: removed, today: mineToday(e) };
  } finally { lock.releaseLock(); }
}

/* Payroll review: editors check off each person's week before saving the payroll PDF.
   Kept in Script Properties as {"2026-12-07": {"Sam Ortiz": "2026-12-08T09:12:00Z"}}, last 16 weeks. */
function reviews_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('payReviews') || '{}'); } catch (e) { return {}; } }
function monday_(ymd) { var p = String(ymd).split('-'), d = new Date(+p[0], +p[1] - 1, +p[2]); d.setDate(d.getDate() - (d.getDay() + 6) % 7);
  return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
function putReviews_(rv) { var ks = Object.keys(rv).sort(); while (ks.length > 16) delete rv[ks.shift()]; PropertiesService.getScriptProperties().setProperty('payReviews', JSON.stringify(rv)); }
function unreview_(who, ymd) { if (!who || !ymd) return; var rv = reviews_(), w = monday_(ymd); if (rv[w] && rv[w][who]) { delete rv[w][who]; putReviews_(rv); } }
function saveReview_(b, data, me) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.week || '') || !data.crew.some(function (c) { return c.name === b.who; })) return { ok: false, error: 'Pick a person and week.' };
  var rv = reviews_(), w = monday_(b.week); rv[w] = rv[w] || {};
  if (b.on) rv[w][b.who] = new Date().toISOString(); else delete rv[w][b.who];
  putReviews_(rv); onEdit(); return { ok: true, reviews: rv };
}

/* {action:'hours', op:add|update|delete, row, item}: editors add, fix or delete any entry. */
function saveHours_(b, data, me) {
  var it = b.item || {}, ss = SpreadsheetApp.getActive(), isDay = /^\d{4}-\d{2}-\d{2}$/;
  var names = data.crew.map(function (c) { return c.name; });
  if (b.op !== 'delete') {
    if (names.indexOf(it.who) < 0) return { ok: false, error: 'Pick who worked.' };
    if (!isJob_(data, it.job)) return { ok: false, error: 'That job is not on the Jobs tab.' };
    if (!isDay.test(it.date || '') || mins_(it['in']) < 0 || (it.out && mins_(it.out) <= mins_(it['in']))) return { ok: false, error: 'Check the date and times.' };
  }
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { ok: false, error: 'Someone else is saving. Try again in a moment.' };
  try {
    var sh = hoursSheet_(ss), head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim().toLowerCase(); });
    data.hours = hours_(ss);
    var was = b.row ? data.hours.filter(function (h) { return h.row === b.row; })[0] : null;
    if (b.op !== 'add' && (!was || (b.who && (was.who !== b.who || was.date !== b.date)))) return { ok: false, moved: true, error: 'That line changed on another phone. Reloading it now.' };
    unreview_(was && was.who, was && was.date); if (b.op !== 'delete') unreview_(it.who, it.date);  // a change re-opens that person's week for review
    if (b.op === 'delete') { sh.deleteRow(b.row); onEdit(); return { ok: true }; }
    var e = { date: it.date, job: it.job, who: it.who, 'in': it['in'], out: it.out || '', lunch: Number(it.lunch) || 0, type: it.type === 'PW' ? 'PW' : 'Reg',
              rate: Math.max(0, Number(it.rate) || 0), note: String(it.note || '').slice(0, 300), sub: String(it.sub || '').trim().slice(0, 60), wt: NOWT_[it.job] ? '' : wt_(it.wt), st: st_(it.st) || jobState_(data, it.job), flag: /^(auto|cap40|set:\d{2}:\d{2})$/.test(it.flag || '') ? it.flag : '' };
    if (b.op === 'update') { sh.getRange(b.row, 1, 1, head.length).setValues([hoursRow_(e, head, me)]); e.row = b.row; } else { sh.appendRow(hoursRow_(e, head, me)); e.row = sh.getLastRow(); }
    onEdit(); return { ok: true, entry: e };
  } finally { lock.releaseLock(); }
}

/* {action:'weekrate', who, week, rate}: one person's regular rate for one Mon-Sun week. Every regular line that week
   gets it (prevailing wage lines keep the job's wage), so past weeks keep what was really paid. */
function saveWeekRate_(b, data, me) {
  var rate = Math.round(Number(b.rate) * 100) / 100;
  if (!data.crew.some(function (c) { return c.name === b.who; }) || !/^\d{4}-\d{2}-\d{2}$/.test(b.week || '')) return { ok: false, error: 'Pick a person and week.' };
  if (!(rate > 0 && rate < 1000)) return { ok: false, error: 'Rate should be a number, like 28.00.' };
  var ss = SpreadsheetApp.getActive(), lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { ok: false, error: 'Someone else is saving. Try again in a moment.' };
  try {
    var sh = hoursSheet_(ss), head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim().toLowerCase(); });
    var w = monday_(b.week), end = addDays_(w, 6), rows = [];
    hours_(ss).forEach(function (e) {
      if (e.who !== b.who || e.date < w || e.date > end || e.type === 'PW' || e.rate === rate) return;
      e.rate = rate; sh.getRange(e.row, 1, 1, head.length).setValues([hoursRow_(e, head, me)]); rows.push(e.row);
    });
    if (rows.length) { unreview_(b.who, w); onEdit(); }
    return { ok: true, rows: rows, rate: rate };
  } finally { lock.releaseLock(); }
}

/* {action:'rates', item:{pay:{name:rate}, rules:{...}}}: pay rates and rules from the app. Prevailing wage stays on each job (Jobs tab, set in Edit job). */
function saveRates_(b, data, me) {
  var it = b.item || {}, ss = SpreadsheetApp.getActive();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { ok: false, error: 'Someone else is saving. Try again in a moment.' };
  try {
    var crewSh = ss.getSheetByName('Crew'), v = crewSh.getDataRange().getValues(), head = v[0].map(function (h) { return String(h).trim().toLowerCase(); });
    var pc = head.indexOf('pay rate ($/hr)');
    if (pc < 0) { pc = head.length; crewSh.getRange(1, pc + 1).setValue('Pay rate ($/hr)').setFontWeight('bold'); }
    var nc = head.indexOf('name');
    for (var i = 1; i < v.length; i++) { var n = String(v[i][nc]).trim(); if (it.pay && n in it.pay) crewSh.getRange(i + 1, pc + 1).setValue(Number(it.pay[n]) > 0 ? Number(it.pay[n]) : ''); }
    if (it.rules) {
      var r = laborRules_(), x = it.rules;
      r.ot = !!x.ot; r.lunch = Math.max(0, Math.min(120, Number(x.lunch) || 0)); r.lunchOver = Number(x.lunchOver) || 5;
      r.close = /^\d{2}:\d{2}$/.test(x.close || '') ? x.close : r.close; r.burden = Math.max(0, Math.min(200, Number(x.burden) || 0));
      if (x.ptoCarry !== undefined) r.ptoCarry = Math.max(0, Math.min(999, Number(x.ptoCarry) || 0));
      if (Array.isArray(x.salary)) r.salary = x.salary.map(function (v) { return String(v).trim().slice(0, 60); }).filter(String).slice(0, 40);
      if (Array.isArray(x.shopSubs)) r.shopSubs = x.shopSubs.map(function (v) { return String(v).trim().slice(0, 40); }).filter(String).slice(0, 12);
      PropertiesService.getScriptProperties().setProperty('laborRules', JSON.stringify(r));
    }
    onEdit(); return { ok: true };
  } finally { lock.releaseLock(); }
}

/* Runs every 15 minutes: anyone still signed in after the auto sign-out time (or from an earlier day) is signed out
   at that time and flagged, so it shows under "Needs a look" on the Labor page. */
function autoSignOut() {
  var ss = SpreadsheetApp.getActive(), tz = ss.getSpreadsheetTimeZone(), rules = laborRules_();
  var today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd'), now = Utilities.formatDate(new Date(), tz, 'HH:mm');
  var sh = ss.getSheetByName('Hours'); if (!sh) return;
  var lock = LockService.getScriptLock(); if (!lock.tryLock(30000)) return;  // a save is running; the next run catches up
  try {
  var data = { hours: hours_(ss) };
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim().toLowerCase(); }), n = 0;
  data.hours.forEach(function (e) {
    if (e.out) return;
    var cap = e.date === today && capAt_(e, data.hours, rules);  // overtime off: signed out at 40 hrs
    if (cap && now >= cap && cap < rules.close) { closeOut_(e, cap, rules, data.hours); e.flag = 'cap40'; sh.getRange(e.row, 1, 1, head.length).setValues([hoursRow_(e, head, 'Signed out at 40 hrs')]); n++; return; }
    var late = mins_(e['in']) >= mins_(rules.close);  // signed in after the auto sign-out time: leave it until the day ends
    if (e.date === today && (now < rules.close || late)) return;
    var t = late ? '23:59' : rules.close;
    closeOut_(e, t, rules, data.hours); e.flag = 'auto'; sh.getRange(e.row, 1, 1, head.length).setValues([hoursRow_(e, head, 'Auto sign-out')]); n++;
  });
  if (n) onEdit();
  } finally { lock.releaseLock(); }
  // Once a day after the auto sign-out time: put where everyone actually signed in on the calendar.
  var props = PropertiesService.getScriptProperties();
  if (now >= rules.close && props.getProperty('calSync') !== today) {
    props.setProperty('calSync', today);
    try { calendarFromSignIns_(Utilities.formatDate(new Date(Date.now() - 6 * 864e5), tz, 'yyyy-MM-dd'), today); } catch (err) { console.error(err); }
  }
  try { shared_(); } catch (err) { console.error(err); }  // keep the app's copy of the sheet ready, so opening the app is quick
}
function calendarFromSignIns60() {
  var ss = SpreadsheetApp.getActive(), tz = ss.getSpreadsheetTimeZone();
  var n = calendarFromSignIns_(Utilities.formatDate(new Date(Date.now() - 59 * 864e5), tz, 'yyyy-MM-dd'), Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd'));
  ss.toast(n ? 'Added or updated ' + n + (n === 1 ? ' day' : ' days') + ' on the calendar from sign-ins.' : 'The calendar already matches the sign-ins.', 'Crew Hub', 6);
}
/* Calendar from sign-ins: for each day and job someone signed into (real jobs only, not Drive time, Shop or
   Job not listed), make sure the Schedule shows it with everyone who signed in, as if it had been scheduled.
   A job with no row that day gets a new row (start = first sign-in). People missing from a one-day row get ticked;
   on a multi-day row they get their own one-day row so the other days don't change. Nobody is ever taken off.
   Rows it adds or changes get a cell note "From sign-ins". Returns how many rows it added or changed. */
function calendarFromSignIns_(from, to) {
  var ss = SpreadsheetApp.getActive(), tz = ss.getSpreadsheetTimeZone();
  var lock = LockService.getScriptLock(); if (!lock.tryLock(30000)) return 0;
  try {
    var data = build_(), sh = ss.getSheetByName('Schedule'); if (!sh) return 0;
    var jobs = {}; data.jobs.concat(data.doneJobs || []).forEach(function (j) { jobs[j.id] = j; });
    var groups = {};
    (data.hours || []).forEach(function (h) {
      if (h.date < from || h.date > to || !/^[A-Z]+-\d+$/.test(h.job) || !jobs[h.job]) return;
      var g = groups[h.date + '|' + h.job] = groups[h.date + '|' + h.job] || { date: h.date, job: h.job, people: [], first: '23:59' };
      if (g.people.indexOf(h.who) < 0) g.people.push(h.who);
      if (h['in'] && h['in'] < g.first) g.first = h['in'];
    });
    var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (x) { return String(x).trim().toLowerCase(); });
    var col = function (x) { return head.indexOf(x); };
    var pcol = function (name) { var i = col(name.toLowerCase()); return i >= 0 ? i : col(name.split(' ')[0].toLowerCase()); };
    var dateOf = function (k) { return new Date(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10)); };
    var adds = [], changed = 0, stamp = 'From sign-ins, ' + Utilities.formatDate(new Date(), tz, 'M/d');
    Object.keys(groups).sort().forEach(function (k) {
      var g = groups[k], on = data.schedule.filter(function (r) { return r.date === g.date && r.job === g.job; });
      var have = []; on.forEach(function (r) { r.crew.forEach(function (n) { if (have.indexOf(n) < 0) have.push(n); }); });
      var missing = g.people.filter(function (n) { return have.indexOf(n) < 0; });
      if (!missing.length) return;
      var single = on.filter(function (r) { return !r.thru; })[0];
      if (single) {  // tick them on that day's own row
        var vals = sh.getRange(single.row, 1, 1, head.length).getValues()[0];
        missing.forEach(function (n) { var i = pcol(n); if (i >= 0) vals[i] = true; });
        if (col('crew') >= 0) vals[col('crew')] = single.crew.concat(missing).join(', ');
        sh.getRange(single.row, 1, 1, head.length).setValues([vals]);
        if (col('date') >= 0) sh.getRange(single.row, col('date') + 1).setNote(stamp + ': added ' + missing.map(function (n) { return n.split(' ')[0]; }).join(', '));
        changed++; return;
      }
      var row = head.map(function () { return ''; }), j = jobs[g.job];
      data.crew.forEach(function (c) { var i = pcol(c.name); if (i >= 0) row[i] = missing.indexOf(c.name) >= 0; });
      if (col('date') >= 0) row[col('date')] = dateOf(g.date);
      if (col('job') >= 0) row[col('job')] = j.id + ' · ' + j.name;
      if (col('start') >= 0 && g.first < '23:59') row[col('start')] = label12_(g.first);
      if (col('crew') >= 0) row[col('crew')] = missing.join(', ');
      adds.push(row);
    });
    if (adds.length) {
      var at = sh.getLastRow() + 1;  // after everything, then sorted into place
      if (at + adds.length - 1 > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), at + adds.length - 1 - sh.getMaxRows());
      sh.getRange(at, 1, adds.length, head.length).setValues(adds);
      if (col('date') >= 0) sh.getRange(at, col('date') + 1, adds.length, 1).setNotes(adds.map(function () { return [stamp]; }));
    }
    if (adds.length || changed) sortSchedule();
    return adds.length + changed;
  } finally { lock.releaseLock(); }
}
function installLaborTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'autoSignOut') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('autoSignOut').timeBased().everyMinutes(15).create();  // every 15 min so the 40-hour sign-out lands on time
}

/* Every job gets its own color in the app (calendar, Labor page, payroll report). A job without one gets the
   palette color fewest open jobs are using, saved to the Jobs tab's App color column so it never changes on its own.
   The first time, jobs keep the colors they already had (scheduled jobs in job-number order). Same list as the app. */
var JOB_PALETTE = ['#22a861', '#2f7be0', '#eba312', '#ec5b37', '#8b5cf6', '#0ea5a5', '#e0418f', '#7fae12', '#b5793a', '#4f6bd8', '#1f4e9c', '#6b7a8f', '#821717', '#824417', '#826717', '#678217', '#3b8217', '#17823b', '#178270', '#176782', '#174482', '#201782', '#551782', '#821770', '#da6262', '#da9462', '#dabc62', '#bcda62', '#8ada62', '#62da8a', '#62dac6', '#62bcda', '#6294da', '#6c62da', '#a862da', '#da62c6', '#914646', '#916546', '#917e46', '#7e9146', '#5f9146', '#46915f', '#469184', '#467e91', '#466591', '#4c4691', '#714691', '#914684'];
function jobColors_(ss, jobs, schedule) {
  var missing = jobs.filter(function (j) { return !j.color; });
  if (!missing.length) return;
  var sh = ss.getSheetByName('Jobs'), head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim().toLowerCase(); });
  var c = head.indexOf('app color');
  if (c < 0) { c = head.length; sh.getRange(1, c + 1).setValue('App color').setFontWeight('bold'); }
  var firstTime = jobs.every(function (j) { return !j.color; });
  var was = firstTime ? Object.keys(schedule.reduce(function (o, r) { if (r.job) o[r.job] = 1; return o; }, {})).sort() : [];
  var use = function (col) { return jobs.filter(function (j) { return j.color === col && !DONE.test(j.status); }).length; };
  missing.sort(function (a, b) { var ia = was.indexOf(a.id), ib = was.indexOf(b.id); return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || (a.id < b.id ? -1 : 1); });
  missing.forEach(function (j) {
    var i = was.indexOf(j.id);
    j.color = i >= 0 ? JOB_PALETTE[i % JOB_PALETTE.length] : JOB_PALETTE.slice().sort(function (x, y) { return use(x) - use(y); })[0];
    sh.getRange(j.row, c + 1).setValue(j.color);
  });
}


/* ---------- PTO (Washington paid sick leave): 1 hr earned for every 40 hrs worked ----------
   PTO tab, one row per day off: Date | Person | Hours | Kind | Status | Note | Requested at | Decided by | Decided at.
   Kind "Used" is time off (Requested, Approved or Denied). Kind "Balance" sets a person's balance as of that date;
   hours worked after it keep adding up. At each new year, the balance carries over up to the cap (WA: at least 40). */
var PTO_HEAD = ['Date', 'Person', 'Hours', 'Kind', 'Status', 'Note', 'Requested at', 'Decided by', 'Decided at'];
function ptoSheet_(ss) {
  var sh = ss.getSheetByName('PTO');
  if (!sh) {
    sh = ss.insertSheet('PTO');
    sh.getRange(1, 1, 1, PTO_HEAD.length).setValues([PTO_HEAD]).setFontWeight('bold');
    sh.setFrozenRows(1); sh.getRange('A:A').setNumberFormat('ddd m/d/yyyy'); sh.getRange('C:C').setNumberFormat('0.00');
  }
  return sh;
}
function pto_(ss) {
  var tz = ss.getSpreadsheetTimeZone(), out = [];
  if (!ss.getSheetByName('PTO')) return out;
  rows_(ss, 'PTO').forEach(function (r) {
    var d = r.date instanceof Date ? Utilities.formatDate(r.date, tz, 'yyyy-MM-dd') : (String(r.date || '').trim().match(/^\d{4}-\d{2}-\d{2}/) || [''])[0], who = txt_(r, 'person');
    if (!d || !who) return;
    var kind = /^bal/i.test(txt_(r, 'kind')) ? 'Balance' : 'Used', st = txt_(r, 'status');
    out.push({ row: r._row, date: d, who: who, hours: Math.round((Number(r.hours) || 0) * 100) / 100, kind: kind,
               status: kind === 'Balance' ? 'Approved' : /^appr/i.test(st) ? 'Approved' : /^den/i.test(st) ? 'Denied' : 'Requested', note: txt_(r, 'note'), by: txt_(r, 'decided by') });
  });
  return out;
}
// Balance now: the last "Balance" row (or 0), plus hours worked after it / 40, minus approved time off after it,
// capped at the carry-over limit at each new year. Same math as the app.
function ptoBal_(hours, pto, who, rules) {
  var mine = pto.filter(function (p) { return p.who === who; }), set = mine.filter(function (p) { return p.kind === 'Balance'; }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.row - b.row; }).pop();
  var from = set ? set.date : '', bal = set ? set.hours : 0, earned = 0, used = 0, ev = [];
  hours.forEach(function (h) { if (h.who === who && h.out && h.date > from) ev.push([h.date, workedM_(h) / 60 / 40]); });
  mine.forEach(function (p) { if (p.kind === 'Used' && p.status === 'Approved' && p.date > from) ev.push([p.date, -p.hours]); });
  ev.sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; });
  var yr = (from || (ev[0] && ev[0][0]) || '').slice(0, 4), cap = rules && rules.ptoCarry !== undefined ? Number(rules.ptoCarry) : 40;
  ev.forEach(function (x) { if (x[0].slice(0, 4) !== yr) { yr = x[0].slice(0, 4); if (bal > cap) bal = cap; } bal += x[1]; if (x[1] > 0) earned += x[1]; else used -= x[1]; });
  var now = String(new Date().getFullYear()); if (yr && yr < now && bal > cap) bal = cap;
  return { bal: Math.round(bal * 100) / 100, earned: Math.round(earned * 100) / 100, used: Math.round(used * 100) / 100, since: from,
           pending: Math.round(mine.filter(function (p) { return p.kind === 'Used' && p.status === 'Requested'; }).reduce(function (n, p) { return n + p.hours; }, 0) * 100) / 100 };
}
/* {action:'pto', op, ...}
   request {from, to, hours, note}: anyone, for themselves; one row per weekday. cancel {row}: their own request.
   Editors: approve / deny {row}, add {who, from, to, hours, note} (already approved), delete {row}, setbal {who, hours}. */
function savePto_(b, data, me) {
  var ss = SpreadsheetApp.getActive(), tz = ss.getSpreadsheetTimeZone(), ed = !!data.editors[me], isDay = /^\d{4}-\d{2}-\d{2}$/, op = b.op;
  if (['request', 'cancel', 'approve', 'deny', 'add', 'delete', 'setbal'].indexOf(op) < 0) return { ok: false, error: 'Unknown change.' };
  if (!ed && ['request', 'cancel'].indexOf(op) < 0) return { ok: false, error: 'Only people with Can edit on the Crew tab can make this change.' };
  var who = op === 'request' ? me : String(b.who || ''), hrs = Math.round(Number(b.hours) * 100) / 100, note = String(b.note || '').trim().slice(0, 200);
  if ((op === 'add' || op === 'setbal') && !data.crew.some(function (c) { return c.name === who; })) return { ok: false, error: 'Pick a person.' };
  var days = [];
  if (op === 'request' || op === 'add') {
    if (!isDay.test(b.from || '') || (b.to && !isDay.test(b.to))) return { ok: false, error: 'Pick the days.' };
    if (!(hrs > 0 && hrs <= 12)) return { ok: false, error: 'Hours a day should be between 0.5 and 12.' };
    var to = b.to && b.to > b.from ? b.to : b.from, d = b.from;
    for (var i = 0; d <= to && i < 31; i++, d = addDays_(b.from, i)) { var wd = new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)).getDay(); if ((wd % 6) || d === b.from) days.push(d); }
    if (days.length > 15) return { ok: false, error: 'That is more than 3 weeks. Split it into smaller requests.' };
  }
  if (op === 'setbal' && !(hrs >= 0 && hrs < 1000)) return { ok: false, error: 'Balance should be a number of hours, like 24.' };
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { ok: false, error: 'Someone else is saving. Try again in a moment.' };
  try {
    var sh = ptoSheet_(ss), head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim().toLowerCase(); });
    var row = function (o) { var v = head.map(function () { return ''; }), put = function (k, x) { var j = head.indexOf(k); if (j >= 0) v[j] = x; }, p = o.date.split('-');
      put('date', new Date(+p[0], +p[1] - 1, +p[2])); put('person', o.who); put('hours', o.hours); put('kind', o.kind); put('status', o.status); put('note', o.note || '');
      put('requested at', o.reqAt || ''); put('decided by', o.by || ''); put('decided at', o.at || ''); return v; };
    var now = new Date(), today = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
    if (op === 'request' || op === 'add') {
      days.forEach(function (d) { sh.appendRow(row({ date: d, who: who, hours: hrs, kind: 'Used', status: op === 'add' ? 'Approved' : 'Requested', note: note, reqAt: op === 'request' ? now : '', by: op === 'add' ? me : '', at: op === 'add' ? now : '' })); if (op === 'add') unreview_(who, d); });
    } else if (op === 'setbal') {
      sh.appendRow(row({ date: today, who: who, hours: hrs, kind: 'Balance', status: 'Approved', note: note || 'Balance set in the app', by: me, at: now }));
    } else {
      // rows: [{row, who, date}] — a request over several days is one row per day. Each is checked before anything changes.
      var all = pto_(ss), picks = (b.rows || []).map(function (x) { var c = all.filter(function (p) { return p.row === Number(x.row); })[0]; return c && c.who === x.who && c.date === x.date ? c : null; });
      if (!picks.length || picks.some(function (c) { return !c; })) return { ok: false, moved: true, error: 'That changed on another phone. Pull down to refresh.' };
      if (op === 'cancel' && picks.some(function (c) { return c.who !== me || c.status !== 'Requested'; })) return { ok: false, error: 'Only a request still waiting can be cancelled.' };
      var c1 = head.indexOf('status'), c2 = head.indexOf('decided by'), c3 = head.indexOf('decided at');
      picks.sort(function (x, y) { return y.row - x.row; }).forEach(function (c) {  // bottom first, so deleting keeps the other row numbers right
        if (op === 'cancel' || op === 'delete') sh.deleteRow(c.row);
        else { if (c1 >= 0) sh.getRange(c.row, c1 + 1).setValue(op === 'approve' ? 'Approved' : 'Denied'); if (c2 >= 0) sh.getRange(c.row, c2 + 1).setValue(me); if (c3 >= 0) sh.getRange(c.row, c3 + 1).setValue(now); }
        if (op !== 'cancel') unreview_(c.who, c.date);
      });
    }
    onEdit(); return { ok: true };
  } finally { lock.releaseLock(); }
}

/* ---------- vehicles ---------- */
// A number from a cell. A number cell that got a date format comes back as a date, so turn it back into the number.
function num_(v) {
  if (v instanceof Date) {
    var z = Utilities.formatDate(v, SpreadsheetApp.getActive().getSpreadsheetTimeZone(), 'Z'), off = (z[0] === '-' ? -1 : 1) * (Number(z.slice(1, 3)) * 60 + Number(z.slice(3, 5)));
    return Math.round(((v.getTime() / 60000 + off) / 1440 + 25569) * 1000) / 1000;
  }
  var n = Number(String(v === undefined || v === null ? '' : v).replace(/[$,\s]/g, '')); return n > 0 ? n : 0;
}
// Adds any missing headers at the end of row 1 and returns the (lowercase) header list.
function needCols_(sh, head, names) {
  var add = names.filter(function (n) { return head.indexOf(n.toLowerCase()) < 0; });
  if (add.length) { var c = sh.getLastColumn() + 1; sh.getRange(1, c, 1, add.length).setValues([add]).setFontWeight('bold'); add.forEach(function (n) { head.push(n.toLowerCase()); }); }
  return head;
}
function vehicles_(ss, day, receipts) {
  var vehicles = [], service = [];
  rows_(ss, 'Vehicles').forEach(function (r) {
    var n = txt_(r, 'vehicle'); if (!n) return;
    var act = r.active === '' || r.active === undefined ? true : !/^(no|false|n|0)$/i.test(String(r.active).trim());
    vehicles.push({ row: r._row, name: n, plate: txt_(r, 'plate'), details: txt_(r, 'year, make, model'), oilEvery: num_(r['oil change every (mi)']) || 5000,
                    regDue: day(r['registration due']), insDue: day(r['insurance due']), start: Math.round(num_(r['starting miles'])), active: act, notes: txt_(r, 'notes') });
  });
  rows_(ss, 'Service').forEach(function (r) {
    var d = day(r.date), v = txt_(r, 'vehicle'); if (!d || !v) return;
    service.push({ row: r._row, date: d, vehicle: v, miles: Math.round(num_(r.odometer)), type: txt_(r, 'type') || 'Other', cost: Math.round(num_(r.cost) * 100) / 100,
                   shop: txt_(r, 'shop'), notes: txt_(r, 'note'), by: txt_(r, 'entered by') });
  });
  vehicles.forEach(function (v) {
    var last = v.start, lastDate = '';
    receipts.concat(service).forEach(function (x) { if (x.vehicle === v.name && x.miles > last) { last = x.miles; lastDate = x.date; } });
    v.last = last; v.lastDate = lastDate;
  });
  return { vehicles: vehicles, service: service };
}
// Highest odometer reading for a vehicle on or before a date (skipping one receipt row being changed).
function vehLast_(data, name, date, skipRow) {
  var v = (data.vehicles || []).filter(function (x) { return x.name === name; })[0], m = v ? v.start : 0;
  (data.receipts || []).forEach(function (r) { if (r.vehicle === name && r.date <= date && r.row !== skipRow && r.miles > m) m = r.miles; });
  (data.service || []).forEach(function (s) { if (s.vehicle === name && s.date <= date && s.miles > m) m = s.miles; });
  return m;
}
function tab_(ss, name, H, widths) {
  var sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); var hr = sh.getRange(1, 1, 1, H.length); hr.setValues([H]); hr.setFontWeight('bold'); sh.setFrozenRows(1); widths.forEach(function (w, i) { sh.setColumnWidth(i + 1, w); }); }
  return sh;
}
function saveVehicle_(b, data, me) {
  var ss = SpreadsheetApp.getActive(), it = b.item || {}, op = b.op;
  if (['add', 'update'].indexOf(op) < 0) return { ok: false, error: 'Unknown change.' };
  var clip = function (v, n) { return String(v === undefined || v === null ? '' : v).trim().slice(0, n || 200); };
  var name = clip(it.name, 60); if (!name) return { ok: false, error: 'Give the vehicle a name, like Truck 1.' };
  var dt = function (v) { v = clip(v, 10); return /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(+v.slice(0, 4), +v.slice(5, 7) - 1, +v.slice(8, 10)) : ''; };
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { ok: false, error: 'Someone else is saving. Try again in a moment.' };
  try {
    var sh = tab_(ss, 'Vehicles', ['Vehicle', 'Plate', 'Year, make, model', 'Oil change every (mi)', 'Registration due', 'Insurance due', 'Starting miles', 'Active', 'Notes'], [150, 100, 200, 150, 130, 130, 120, 70, 260]);
    var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim().toLowerCase(); });
    var col = function (h) { return head.indexOf(h); }, row;
    var other = (data.vehicles || []).filter(function (v) { return v.name.toLowerCase() === name.toLowerCase() && v.row !== Number(b.row); })[0];
    if (other) return { ok: false, error: 'There is already a vehicle called ' + other.name + '.' };
    if (op === 'update') {
      row = Number(b.row); var was = (data.vehicles || []).filter(function (v) { return v.row === row; })[0];
      if (!was || was.name !== (b.expect || {}).name) return { ok: false, error: 'The Vehicles tab changed. Pull down to refresh and try again.' };
    } else row = firstEmpty_(sh, ['vehicle']);
    var vals = op === 'update' ? sh.getRange(row, 1, 1, head.length).getValues()[0] : head.map(function () { return ''; });
    var put = function (h, v) { if (col(h) >= 0) vals[col(h)] = v; };
    put('vehicle', name); put('plate', clip(it.plate, 20)); put('year, make, model', clip(it.details, 80));
    put('oil change every (mi)', Math.round(num_(it.oilEvery)) || 5000); put('registration due', dt(it.regDue)); put('insurance due', dt(it.insDue));
    put('starting miles', Math.round(num_(it.start)) || ''); put('active', it.active === false || it.active === 'no' ? 'No' : 'Yes'); put('notes', clip(it.notes, 300));
    sh.getRange(row, 1, 1, head.length).setValues([vals]);
    // A renamed vehicle keeps its history.
    if (op === 'update' && b.expect && b.expect.name !== name) ['Receipts', 'Service'].forEach(function (t) {
      var s2 = ss.getSheetByName(t); if (!s2 || s2.getLastRow() < 2) return;
      var h2 = s2.getRange(1, 1, 1, s2.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim().toLowerCase(); }), c = h2.indexOf('vehicle');
      if (c < 0) return; var rg = s2.getRange(2, c + 1, s2.getLastRow() - 1, 1), v = rg.getValues();
      var hit = false; v.forEach(function (x) { if (String(x[0]).trim() === b.expect.name) { x[0] = name; hit = true; } }); if (hit) rg.setValues(v);
    });
    onEdit();
    return { ok: true };
  } finally { lock.releaseLock(); }
}
function saveService_(b, data, me) {
  var ss = SpreadsheetApp.getActive(), tz = ss.getSpreadsheetTimeZone(), it = b.item || {}, op = b.op;
  if (['add', 'update', 'delete'].indexOf(op) < 0) return { ok: false, error: 'Unknown change.' };
  var clip = function (v, n) { return String(v === undefined || v === null ? '' : v).trim().slice(0, n || 300); };
  var today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { ok: false, error: 'Someone else is saving. Try again in a moment.' };
  try {
    var sh = tab_(ss, 'Service', ['Date', 'Vehicle', 'Odometer', 'Type', 'Cost', 'Shop', 'Note', 'Entered by', 'Entered at'], [96, 150, 100, 120, 90, 170, 280, 130, 140]);
    var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim().toLowerCase(); });
    var col = function (h) { return head.indexOf(h); }, row = Number(b.row);
    if (op !== 'add') {
      var was = (data.service || []).filter(function (s) { return s.row === row; })[0], ex = b.expect || {};
      if (!was || was.vehicle !== ex.vehicle || was.date !== ex.date) return { ok: false, error: 'This entry changed. Pull down to refresh and try again.' };
    }
    if (op === 'delete') { sh.deleteRow(row); onEdit(); return { ok: true }; }
    var veh = (data.vehicles || []).filter(function (v) { return v.name === it.vehicle; })[0];
    if (!veh) return { ok: false, error: 'Pick the vehicle.' };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(it.date || '') || it.date > today) return { ok: false, error: 'Pick the date of the service.' };
    var mi = Math.round(num_(it.miles)); if (!(mi > 0 && mi < 2000000)) return { ok: false, error: 'Type the odometer miles, like 84210.' };
    var cost = it.cost === '' || it.cost === undefined ? '' : Math.round(num_(it.cost) * 100) / 100;
    var vals = op === 'update' ? sh.getRange(row, 1, 1, head.length).getValues()[0] : head.map(function () { return ''; });
    var put = function (h, v) { if (col(h) >= 0) vals[col(h)] = v; };
    put('date', new Date(+it.date.slice(0, 4), +it.date.slice(5, 7) - 1, +it.date.slice(8, 10))); put('vehicle', veh.name); put('odometer', mi);
    put('type', clip(it.type, 40) || 'Other'); put('cost', cost); put('shop', clip(it.shop, 120)); put('note', clip(it.notes, 300));
    if (op === 'add') { put('entered by', me); put('entered at', new Date()); row = firstEmpty_(sh, ['date', 'vehicle']); }
    sh.getRange(row, 1, 1, head.length).setValues([vals]);
    if (col('odometer') >= 0) sh.getRange(row, col('odometer') + 1).setNumberFormat('#,##0');
    onEdit();
    return { ok: true };
  } finally { lock.releaseLock(); }
}

/* ---------- sign-out reminder (iPhone web app) ----------
   A phone that turns the reminder on saves its push address in the Push tab. Around 5 PM a scheduled job
   (GitHub Actions in the private app repo, signed in with an editor's code) asks pushDue_ who is still signed in
   and sends those phones "Don't forget to sign out". Phones that are gone are dropped. */
var PUSH_H = ['Who', 'Endpoint', 'Keys', 'Device', 'Added'];
function savePush_(b, me) {
  var ss = SpreadsheetApp.getActive(), sub = b.sub || {}, ep = String(sub.endpoint || '').trim();
  if (!/^https:\/\/[^\s]{10,900}$/.test(ep)) return { ok: false, error: 'Could not turn on reminders on this phone.' };
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { ok: false, error: 'Someone else is saving. Try again in a moment.' };
  try {
    var sh = tab_(ss, 'Push', PUSH_H, [140, 420, 300, 120, 150]), last = sh.getLastRow();
    var eps = last > 1 ? sh.getRange(2, 2, last - 1, 1).getValues().map(function (r) { return String(r[0]); }) : [];
    for (var i = eps.length - 1; i >= 0; i--) if (eps[i] === ep) sh.deleteRow(i + 2);
    if (b.op !== 'off') {
      var keys = sub.keys || {};
      if (!keys.p256dh || !keys.auth) return { ok: false, error: 'Could not turn on reminders on this phone.' };
      sh.appendRow([me, ep, JSON.stringify({ p256dh: String(keys.p256dh).slice(0, 200), auth: String(keys.auth).slice(0, 100) }), String(b.device || '').slice(0, 40), new Date()]);
    }
    return { ok: true };
  } finally { lock.releaseLock(); }
}
function pushDue_(b) {
  var ss = SpreadsheetApp.getActive(), tz = ss.getSpreadsheetTimeZone(), today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  // The sender makes its push keys from this random seed (kept here, never in the repo) and sends back the public half,
  // which the hub gives every phone so it can turn the reminder on.
  var props = PropertiesService.getScriptProperties(), seed = props.getProperty('pushSeed');
  if (!seed) { seed = Utilities.getUuid() + Utilities.getUuid(); props.setProperty('pushSeed', seed); }
  if (/^[A-Za-z0-9_-]{80,100}$/.test(String(b.setPub || ''))) props.setProperty('pushPub', String(b.setPub));
  var keyInfo = { seed: seed, pub: props.getProperty('pushPub') || '' };
  var sh = ss.getSheetByName('Push'); if (!sh || sh.getLastRow() < 2) return { ok: true, due: [], seed: keyInfo.seed, pub: keyInfo.pub };
  var gone = (b.gone || []).map(String);
  if (gone.length) {
    var v = sh.getRange(2, 2, sh.getLastRow() - 1, 1).getValues();
    for (var i = v.length - 1; i >= 0; i--) if (gone.indexOf(String(v[i][0])) >= 0) sh.deleteRow(i + 2);
    if (sh.getLastRow() < 2) return { ok: true, due: [], seed: keyInfo.seed, pub: keyInfo.pub };
  }
  var names = {}; rows_(ss, 'Jobs').forEach(function (r) { var id = txt_(r, 'job id').toUpperCase(); if (id) names[id] = txt_(r, 'job name') || txt_(r, 'name') || id; });
  names.DRIVE = 'Drive time'; names.SHOP = 'the shop'; names.NEW = 'your job';
  var open = {}; hours_(ss).forEach(function (h) { if (h.date === today && !h.out) open[h.who] = h; });
  var due = [];
  sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues().forEach(function (r) {
    var who = String(r[0]), h = open[who]; if (!h) return;
    var keys = {}; try { keys = JSON.parse(r[2]); } catch (e) { return; }
    due.push({ who: who, endpoint: String(r[1]), keys: keys, job: names[h.job] || h.job, since: h['in'] });
  });
  return { ok: true, due: due, seed: keyInfo.seed, pub: keyInfo.pub };
}


/* ---------- Punchlist inbox (Claude Duet -> Punchlist app) ----------
   Punchlist tab: For | Reminder | When | Added | Picked up
   Claude Duet (or anyone) adds a row: For = the person's first name, Reminder = the task in plain words
   (it can end with #jobs or ! like in the app), When = date and time it should go off (optional), Added = now.
   The Punchlist app on that person's phone asks  ?u=CODE&punch=1  about every 15 minutes, saves the new ones
   and sets their alarms, then POSTs {action:'punch', got:[keys]} so the row gets a Picked up time and
   is never sent again. Rows can be deleted any time after they are picked up. */
var PUNCH_H = ['For', 'Reminder', 'When', 'Added', 'Picked up'];
function punchRows_(ss, me) {
  var tz = ss.getSpreadsheetTimeZone(), full = me.toLowerCase(), first = full.split(' ')[0], out = [];
  rows_(ss, 'Punchlist').forEach(function (r) {
    var who = txt_(r, 'for').toLowerCase(), text = txt_(r, 'reminder').slice(0, 300);
    if (!text || txt_(r, 'picked up')) return;
    if (who !== full && who !== first && who.split(' ')[0] !== first) return;
    var w = r['when'], shown = String((r._shown || {})['when'] || '').trim(), at = null, allDay = false;
    if (w instanceof Date) {
      at = w.getTime();
      allDay = Utilities.formatDate(w, tz, 'HH:mm') === '00:00' && !/\d:\d/.test(shown);
    } else if (String(w || '').trim()) {
      var s = String(w).trim().replace(/\s+/g, ' ').toUpperCase().replace(/([0-9])(AM|PM)$/, '$1 $2');
      var fm = ['yyyy-MM-dd HH:mm', "yyyy-MM-dd'T'HH:mm", 'yyyy-MM-dd h:mm a', 'M/d/yyyy h:mm a', 'M/d/yyyy HH:mm', 'yyyy-MM-dd', 'M/d/yyyy'];
      for (var i = 0; i < fm.length && at === null; i++) {
        try { var d = Utilities.parseDate(s.slice(0, 19), tz, fm[i]); if (d && !isNaN(d)) { at = d.getTime(); allDay = !/[Hh]/.test(fm[i]); } } catch (err) {}
      }
    }
    var added = r['added'] instanceof Date ? r['added'].getTime() : null;
    var key = Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, who + '|' + text + '|' + shown + '|' + (added || ''))).slice(0, 16);
    out.push({ k: key, row: r._row, text: text, at: at, allDay: allDay, added: added });
  });
  return out;
}
function punchGet_(code) {
  var ss = SpreadsheetApp.getActive(), me = laborData_(ss).codes[code], out = { me: me || null, items: [] };
  if (me) out.items = punchRows_(ss, me).map(function (x) { return { k: x.k, text: x.text, at: x.at, allDay: x.allDay, added: x.added }; });
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}
function punchGot_(b, me) {
  var ss = SpreadsheetApp.getActive(), got = {}, n = 0;
  (b.got || []).slice(0, 200).forEach(function (k) { got[String(k)] = 1; });
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { ok: false, error: 'Busy. Try again in a moment.' };
  try {
    var sh = tab_(ss, 'Punchlist', PUNCH_H, [90, 360, 150, 150, 150]);
    var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim().toLowerCase(); });
    var col = head.indexOf('picked up') + 1;
    if (!col) { col = head.length + 1; sh.getRange(1, col).setValue('Picked up').setFontWeight('bold'); }
    punchRows_(ss, me).forEach(function (x) { if (got[x.k]) { sh.getRange(x.row, col).setValue(new Date()); n++; } });
  } finally { lock.releaseLock(); }
  return { ok: true, marked: n };
}

/* ---------- Sales side (office only): bids, GCs, people, proposal lines ----------
 * Tabs (made the first time something is saved):
 *   Bids    ID | Project | Status | GCs | Bid due | Base bid | Address | Got by | Data
 *           Data holds the whole bid (GCs it went to, alternates, checklist…) as JSON. The other columns are a
 *           read-only summary for people looking at the sheet; the app only reads ID and Data.
 *   GCs     ID | Name | Kind | City | Pay terms | Retainage % | Insurance cert expires | Master agreement signed | Days to pay | Notes
 *           Days to pay is filled in from QuickBooks (Claude does it); the app never writes it.
 *   People  ID | Name | Role | GC | Phone | Email | Notes      (GC = the GC's name)
 * Proposal standard lines (includes, excludes, terms) live in the script property propCfg.
 * Only people with Can edit get any of it, and only they can save it.
 * Bid invites: each office person runs the Invite reader script (gas/InviteReader.gs) in their own Google
 * account once a day. It reads their own Gmail and sends new invites here ({action:'invite'}).
 */
var BIDS_H = ['ID', 'Project', 'Status', 'GCs', 'Bid due', 'Base bid', 'Address', 'Got by', 'Data'];
var GCS_H = ['ID', 'Name', 'Kind', 'City', 'Pay terms', 'Retainage %', 'Insurance cert expires', 'Master agreement signed', 'Days to pay', 'Notes'];
var PPL_H = ['ID', 'Name', 'Role', 'GC', 'Phone', 'Email', 'Notes'];
var PROP_DEF = { incl: ['Labor, materials and equipment to complete the painting scope above', 'Surface prep per manufacturer\'s instructions', 'Two finish coats unless the spec calls for more', 'Daily cleanup of our work areas'],
  excl: ['Bonds, unless listed in the bid', 'Wall covering, staining of new millwork, and FRP', 'Patching of drywall beyond minor touch-up', 'Work after hours or on weekends', 'Lead or hazardous material abatement', 'Painting of factory-finished items'],
  terms: 'Price good for 30 days. Payment per the subcontract. Change orders billed at time and materials.' };
function ymd_(v, tz) { if (v instanceof Date) return Utilities.formatDate(v, tz, 'yyyy-MM-dd'); v = String(v || '').trim();
  var m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); if (m) return m[3] + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2);
  return /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : ''; }
function sales_(merge) {
  var ss = SpreadsheetApp.getActive(), tz = ss.getSpreadsheetTimeZone();
  if (merge) salesPlain_(ss, tz);
  var cos = rows_(ss, 'GCs').filter(function (r) { return txt_(r, 'id') && txt_(r, 'name'); }).map(function (r) {
    return { id: txt_(r, 'id'), name: txt_(r, 'name'), kind: txt_(r, 'kind'), city: txt_(r, 'city'), notes: txt_(r, 'notes'),
      terms: { pay: txt_(r, 'pay terms'), ret: txt_(r, 'retainage %') === '' ? '' : num_(r['retainage %']), coi: ymd_(r['insurance cert expires'], tz), msa: ymd_(r['master agreement signed'], tz), days: Math.round(num_(r['days to pay'])) || 0 } }; });
  var byName = {}; cos.forEach(function (c) { byName[c.name.toLowerCase()] = c.id; });
  var people = rows_(ss, 'People').filter(function (r) { return txt_(r, 'id') && txt_(r, 'name'); }).map(function (r) {
    return { id: txt_(r, 'id'), name: txt_(r, 'name'), role: txt_(r, 'role'), co: byName[txt_(r, 'gc').toLowerCase()] || '', phone: txt_(r, 'phone'), email: txt_(r, 'email'), notes: txt_(r, 'notes') }; });
  var bids = [];
  rows_(ss, 'Bids').forEach(function (r) { var d; try { d = JSON.parse(String(r.data || '')); } catch (e) { return; } if (d && d.id) bids.push(d); });
  var cfg; try { cfg = JSON.parse(PropertiesService.getScriptProperties().getProperty('propCfg') || 'null'); } catch (e) { cfg = null; }
  var ct; try { ct = JSON.parse(PropertiesService.getScriptProperties().getProperty('costCt') || '{}'); } catch (e) { ct = {}; }
  return { bids: bids, cos: cos, people: people, propCfg: cfg || PROP_DEF, costs: merge ? costs_(ss, tz) : [], costCt: ct || {}, chgs: merge ? chgs_(ss, tz) : [] };
}
function salesRow_(sh, head, id) {
  var c = head.indexOf('id'); if (c < 0 || sh.getLastRow() < 2) return 0;
  var v = sh.getRange(2, c + 1, sh.getLastRow() - 1, 1).getValues();
  for (var i = 0; i < v.length; i++) if (String(v[i][0]).trim() === id) return i + 2;
  return 0;
}
function salesHead_(sh) { return sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim().toLowerCase(); }); }
var BSTAT_ = function (b) { var to = b.to || []; return b.stage === 'new' ? 'New invite' : b.stage === 'pass' ? 'Passed' : to.some(function (t) { return t.st === 'won'; }) ? 'Won' : to.length && to.every(function (t) { return t.st === 'lost'; }) ? 'Lost' : to.some(function (t) { return t.st === 'sent'; }) ? 'Sent' : 'To price'; };
function putBid_(ss, b, cosById, at) {
  var sh = tab_(ss, 'Bids', BIDS_H, [90, 260, 90, 220, 100, 100, 260, 90, 300]), head = salesHead_(sh), row = at || salesRow_(sh, head, b.id) || firstEmpty_(sh, ['id', 'project']);
  var vals = head.map(function () { return ''; }), put = function (h, v) { if (head.indexOf(h) >= 0) vals[head.indexOf(h)] = v; };
  put('id', b.id); put('project', b.name); put('status', BSTAT_(b)); put('gcs', (b.to || []).map(function (t) { return (cosById[t.co] || {}).name || ''; }).filter(String).join(', '));
  put('bid due', b.due || ''); put('base bid', b.amount || ''); put('address', b.address || ''); put('got by', b.gotBy || ''); put('data', JSON.stringify(b));
  sh.getRange(row, 1, 1, head.length).setValues([vals]);
}
/* Plain rows: a row on the Bids tab with a Project but no ID was typed by a person or by Claude (the bid-invite
   workflow adds one when a bid is priced or sent). Columns used: Project, Status (Sent or To price), GCs (names,
   comma between), Bid due, Base bid, Address, Got by. Data may hold extra JSON: {"alts":[{"name","amount"}],
   "scope":"…","notes":"…","addenda":2,"sent":"2026-12-12"}. It is folded into the bid with the same project name
   (or address), usually the invite, and the plain row is removed. With no match it becomes a new bid. */
function salesPlain_(ss, tz) {
  var sh = ss.getSheetByName('Bids'); if (!sh || sh.getLastRow() < 2) return;
  var head = salesHead_(sh), v = sh.getRange(2, 1, sh.getLastRow() - 1, head.length).getValues(), col = function (h) { return head.indexOf(h); };
  var plain = []; v.forEach(function (r, i) { if (!String(r[col('id')]).trim() && String(r[col('project')] || '').trim()) plain.push(i + 2); });
  if (!plain.length) return;
  var lock = LockService.getScriptLock(); if (!lock.tryLock(5000)) return;  // someone is saving; the next open picks it up
  try {
    var clip = function (x, n) { return String(x === undefined || x === null ? '' : x).trim().slice(0, n || 300); };
    var norm = function (x) { return String(x || '').toLowerCase().replace(/[^a-z0-9]/g, ''); };
    var money = function (x) { return Math.round((Number(String(x || '').replace(/[$,\s]/g, '')) || 0) * 100) / 100; };
    var today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd'), gone = [];
    plain.forEach(function (rowNo) {
      var S = sales_(), r = sh.getRange(rowNo, 1, 1, head.length).getValues()[0], get = function (h) { return col(h) < 0 ? '' : r[col(h)]; };
      var x = {}; try { x = JSON.parse(String(get('data') || '{}')) || {}; } catch (e) { x = {}; }
      var name = clip(get('project'), 200), addr = clip(get('address'), 300), st = clip(get('status')).toLowerCase();
      var b = S.bids.filter(function (o) { return o.stage !== 'pass' && (norm(o.name) === norm(name) || (addr && norm(o.address) === norm(addr))); })[0];
      var into = b ? salesRow_(sh, head, b.id) : 0;
      if (!b) b = { id: 'b' + Utilities.getUuid().slice(0, 8), name: name, stage: null, to: [], address: addr, type: '', pw: false, due: '', dueTime: '', walk: '', amount: 0, alts: [], addenda: 0, chk: {}, scope: '', notes: '', got: today, gotBy: clip(get('got by'), 80) };
      if (b.stage === 'new') b.stage = null;  // priced, so it's no longer just an invite
      if (!b.address && addr) b.address = addr;
      var due = ymd_(get('bid due'), tz); if (due) b.due = due;
      if (money(get('base bid')) > 0) b.amount = money(get('base bid'));
      clip(get('gcs'), 600).split(/\s*[,;]\s*/).filter(String).forEach(function (g) {
        var w = norm(g.split(/[\s,]+/)[0]), co = S.cos.filter(function (c) { return norm(c.name) === norm(g) || (w.length > 3 && norm(c.name).indexOf(w) === 0); })[0];
        if (!co) { co = { id: 'c' + Utilities.getUuid().slice(0, 8), name: g.replace(/,?\s+(inc\.?|llc|company llc|co\.?)$/i, ''), kind: 'GC', terms: {} }; salesWrite_(ss, 'co', 'put', co.id, co, clip); S = sales_(); }
        if (!(b.to || []).some(function (t) { return t.co === co.id; })) b.to.push({ co: co.id, contact: '', st: 'bid', sent: '' });
      });
      if (Array.isArray(x.alts) && x.alts.length) b.alts = x.alts.slice(0, 20).map(function (a) { return { name: clip(a.name, 200), amount: money(a.amount), ok: false }; }).filter(function (a) { return a.name; });
      if (x.scope) b.scope = clip(x.scope, 4000);
      if (x.notes) b.notes = [b.notes, clip(x.notes, 1000)].filter(String).join('\n');
      if (+x.addenda >= 0 && x.addenda !== undefined && x.addenda !== '') b.addenda = Math.round(+x.addenda);
      if (st === 'sent') (b.to || []).forEach(function (t) { if (t.st === 'bid') { t.st = 'sent'; t.sent = ymd_(x.sent, tz) || today; } });
      var cosById = {}; S.cos.forEach(function (c) { cosById[c.id] = c; });
      putBid_(ss, b, cosById, into || rowNo);
      if (into) gone.push(rowNo);
    });
    gone.sort(function (a, b) { return b - a; }).forEach(function (rw) { sh.deleteRow(rw); });
  } finally { lock.releaseLock(); }
}
function saveSales_(b, me) {
  var ss = SpreadsheetApp.getActive(), it = b.item || {}, kind = b.kind, op = b.op === 'del' ? 'del' : 'put';
  var clip = function (v, n) { return String(v === undefined || v === null ? '' : v).trim().slice(0, n || 300); };
  var id = clip(it.id, 40); if (kind !== 'cfg' && !/^[A-Za-z0-9_-]+$/.test(id)) return { ok: false, error: 'Missing id.' };
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { ok: false, error: 'Someone else is saving. Try again in a moment.' };
  try { return salesWrite_(ss, kind, op, id, it, clip); } finally { lock.releaseLock(); }
}
/* Admin > Costs (2026-12-14): office bills, invoices and receipts that were downloaded and dropped in (no QuickBooks).
   One row per cost on the Costs tab. Job holds the job ID, blank for company overhead. The last 400 days go to the app.
   A row typed with no ID (by a person, or by Claude from a file sent in chat) gets one the next time the app loads. */
var COSTS_H = ['ID', 'Date', 'Vendor', 'Amount', 'Job', 'Category', 'Type', 'Ref #', 'Note', 'File', 'Entered by', 'Added'];
// Change orders on a job. Approved ones add to (or, if negative, take off) the job's contract.
var CHG_H = ['ID', 'Job', 'CO #', 'Date', 'Description', 'Amount', 'Status', 'Note', 'Entered by', 'Added'];
var CHG_ST_ = ['Approved', 'Pending', 'Rejected'];
function sNum_(v) { var n = Number(String(v === undefined || v === null ? '' : v).replace(/[$,\s]/g, '').replace(/^\((.*)\)$/, '-$1')); return isFinite(n) ? n : 0; }  // a deduct CO is negative
function chgs_(ss, tz) {
  var sh = ss.getSheetByName('Change orders'); if (!sh || sh.getLastRow() < 2) return [];
  var out = [], needId = [];
  rows_(ss, 'Change orders').forEach(function (r) {
    var id = txt_(r, 'id'), job = jobId(txt_(r, 'job')), a = Math.round(sNum_(r.amount) * 100) / 100; if (!job || !a) return;
    if (!id) { id = 'g' + Utilities.getUuid().slice(0, 8); needId.push([r._row, id]); }  // a row typed in the sheet (or by Claude) gets an ID
    var st = txt_(r, 'status'); st = CHG_ST_.filter(function (x) { return x.toLowerCase() === st.toLowerCase(); })[0] || 'Approved';
    out.push({ id: id, job: job, num: txt_(r, 'co #'), date: ymd_(r.date, tz), desc: txt_(r, 'description'), amount: a, status: st, note: txt_(r, 'note'), by: txt_(r, 'entered by') });
  });
  if (needId.length) { var lock = LockService.getScriptLock(); if (lock.tryLock(3000)) { try { var c = salesHead_(sh).indexOf('id') + 1; if (c) needId.forEach(function (x) { sh.getRange(x[0], c).setValue(x[1]); }); } finally { lock.releaseLock(); } } }
  return out;
}
var COST_CATS_ = ['Materials', 'Subs', 'Equipment', 'Fuel', 'Vehicles', 'Meals & travel', 'Insurance', 'Office & phone', 'Rent & utilities', 'Other'];
function costs_(ss, tz) {
  var sh = ss.getSheetByName('Costs'); if (!sh || sh.getLastRow() < 2) return [];
  var since = Utilities.formatDate(new Date(Date.now() - 400 * 864e5), tz, 'yyyy-MM-dd'), jobs = {}, out = [], needId = [];
  rows_(ss, 'Jobs').forEach(function (r) { var id = txt_(r, 'job id').toUpperCase(), nm = txt_(r, 'job name'); if (id) { jobs[id.toLowerCase()] = id; if (nm) jobs[nm.toLowerCase()] = id; } });
  rows_(ss, 'Costs').forEach(function (r) {
    var date = ymd_(r.date, tz), amount = Math.round(num_(r.amount) * 100) / 100; if (!date || !amount) return;
    var id = txt_(r, 'id'); if (!id) { id = 'c' + Utilities.getUuid().slice(0, 8); needId.push([r._row, id]); }
    if (date < since) return;
    var job = txt_(r, 'job'); if (jobs[job.toLowerCase()]) job = jobs[job.toLowerCase()];
    if (/^(overhead|company|company overhead|none|-)$/i.test(job)) job = '';
    var cat = txt_(r, 'category'); if (COST_CATS_.indexOf(cat) < 0) cat = 'Other';
    out.push({ id: id, date: date, vendor: txt_(r, 'vendor'), amount: amount, job: job, cat: cat, kind: txt_(r, 'type') || 'Bill', ref: txt_(r, 'ref #'), note: txt_(r, 'note'), file: txt_(r, 'file'), by: txt_(r, 'entered by') });
  });
  if (needId.length) { var lock = LockService.getScriptLock(); if (lock.tryLock(3000)) { try { var c = salesHead_(sh).indexOf('id') + 1; if (c) needId.forEach(function (x) { sh.getRange(x[0], c).setValue(x[1]); }); } finally { lock.releaseLock(); } } }
  return out;
}
// The write itself. The caller holds the script lock.
function salesWrite_(ss, kind, op, id, it, clip) {
  {
    if (kind === 'costct') { var P = PropertiesService.getScriptProperties(), m = {}; try { m = JSON.parse(P.getProperty('costCt') || '{}') || {}; } catch (e) { m = {}; }
      var a = Math.round(num_(it.amount) * 100) / 100; if (a > 0) m[id] = a; else delete m[id]; P.setProperty('costCt', JSON.stringify(m)); return { ok: true }; }
    if (kind === 'cost') {
      var shc = tab_(ss, 'Costs', COSTS_H, [90, 100, 200, 100, 80, 130, 90, 110, 260, 200, 130, 100]), hc = salesHead_(shc), rc = salesRow_(shc, hc, id);
      if (op === 'del') { if (rc) shc.deleteRow(rc); return { ok: true }; }
      var amt = Math.round(num_(it.amount) * 100) / 100, d = clip(it.date, 10);
      if (!(amt > 0)) return { ok: false, error: 'Type the amount.' };
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return { ok: false, error: 'Pick the date on the bill.' };
      var cv = rc ? shc.getRange(rc, 1, 1, hc.length).getValues()[0] : hc.map(function () { return ''; }), put = function (h, v) { if (hc.indexOf(h) >= 0) cv[hc.indexOf(h)] = v; };
      put('id', id); put('date', new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10))); put('vendor', clip(it.vendor, 120)); put('amount', amt); put('job', clip(it.job, 40));
      put('category', COST_CATS_.indexOf(it.cat) >= 0 ? it.cat : 'Other'); put('type', clip(it.kind, 20)); put('ref #', clip(it.ref, 60)); put('note', clip(it.note, 500)); put('file', clip(it.file, 200));
      if (!rc) { put('entered by', clip(it.by, 80)); put('added', new Date()); }
      shc.getRange(rc || firstEmpty_(shc, ['id', 'date', 'amount']), 1, 1, hc.length).setValues([cv]);
      return { ok: true };
    }
    if (kind === 'chg') {
      var shg = tab_(ss, 'Change orders', CHG_H, [90, 80, 70, 100, 300, 100, 90, 240, 130, 100]), hg = salesHead_(shg), rg = salesRow_(shg, hg, id);
      if (op === 'del') { if (rg) shg.deleteRow(rg); return { ok: true }; }
      var ga = Math.round(sNum_(it.amount) * 100) / 100, gd = clip(it.date, 10);
      if (!ga) return { ok: false, error: 'Type the amount of the change order.' };
      if (!jobId(it.job)) return { ok: false, error: 'Pick the job.' };
      var gv = rg ? shg.getRange(rg, 1, 1, hg.length).getValues()[0] : hg.map(function () { return ''; }), gput = function (h, v) { if (hg.indexOf(h) >= 0) gv[hg.indexOf(h)] = v; };
      gput('id', id); gput('job', jobId(it.job)); gput('co #', clip(it.num, 20)); gput('date', /^\d{4}-\d{2}-\d{2}$/.test(gd) ? new Date(+gd.slice(0, 4), +gd.slice(5, 7) - 1, +gd.slice(8, 10)) : '');
      gput('description', clip(it.desc, 500)); gput('amount', ga); gput('status', CHG_ST_.indexOf(it.status) >= 0 ? it.status : 'Approved'); gput('note', clip(it.note, 500));
      if (!rg) { gput('entered by', clip(it.by, 80)); gput('added', new Date()); }
      shg.getRange(rg || firstEmpty_(shg, ['id', 'job', 'amount']), 1, 1, hg.length).setValues([gv]);
      return { ok: true };
    }
    if (kind === 'cfg') { var ln = function (a) { return (a || []).map(function (x) { return clip(x, 200); }).filter(String).slice(0, 30); };
      PropertiesService.getScriptProperties().setProperty('propCfg', JSON.stringify({ incl: ln(it.incl), excl: ln(it.excl), terms: clip(it.terms, 600) })); return { ok: true }; }
    if (kind === 'bid') {
      if (op === 'del') { var sh0 = ss.getSheetByName('Bids'); if (sh0) { var r0 = salesRow_(sh0, salesHead_(sh0), id); if (r0) sh0.deleteRow(r0); } return { ok: true }; }
      if (!clip(it.name)) return { ok: false, error: 'Give the bid a project name.' };
      var s = JSON.stringify(it); if (s.length > 40000) return { ok: false, error: 'This bid is too long to save. Shorten the notes or scope.' };
      var cosById = {}; sales_().cos.forEach(function (c) { cosById[c.id] = c; });
      putBid_(ss, JSON.parse(s), cosById); return { ok: true };
    }
    var dt = function (v) { v = clip(v, 10); return /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(+v.slice(0, 4), +v.slice(5, 7) - 1, +v.slice(8, 10)) : ''; };
    if (kind === 'co') {
      if (!clip(it.name)) return { ok: false, error: 'Give the GC a name.' };
      var sh = tab_(ss, 'GCs', GCS_H, [80, 220, 120, 120, 140, 100, 160, 170, 100, 300]), head = salesHead_(sh), row = salesRow_(sh, head, id);
      var other = sales_().cos.filter(function (c) { return c.name.toLowerCase() === clip(it.name).toLowerCase() && c.id !== id; })[0];
      if (other) return { ok: false, error: 'There is already a GC called ' + other.name + '.' };
      var vals = row ? sh.getRange(row, 1, 1, head.length).getValues()[0] : head.map(function () { return ''; }), put = function (h, v) { if (head.indexOf(h) >= 0) vals[head.indexOf(h)] = v; };
      var t = it.terms || {}, oldName = row ? String(vals[head.indexOf('name')]).trim() : '';
      put('id', id); put('name', clip(it.name, 120)); put('kind', clip(it.kind, 60)); put('city', clip(it.city, 80)); put('pay terms', clip(t.pay, 80));
      put('retainage %', t.ret === '' || t.ret === undefined ? '' : num_(t.ret)); put('insurance cert expires', dt(t.coi)); put('master agreement signed', dt(t.msa)); put('notes', clip(it.notes, 1000));
      sh.getRange(row || firstEmpty_(sh, ['id', 'name']), 1, 1, head.length).setValues([vals]);
      if (oldName && oldName !== clip(it.name, 120)) {  // a renamed GC keeps its people
        var ps = ss.getSheetByName('People'); if (ps && ps.getLastRow() > 1) { var ph = salesHead_(ps), gc = ph.indexOf('gc'), rg = ps.getRange(2, gc + 1, ps.getLastRow() - 1, 1), pv = rg.getValues();
          pv.forEach(function (x) { if (String(x[0]).trim() === oldName) x[0] = clip(it.name, 120); }); rg.setValues(pv); } }
      return { ok: true };
    }
    if (kind === 'person') {
      var shp = tab_(ss, 'People', PPL_H, [80, 180, 160, 180, 130, 230, 300]), hp = salesHead_(shp), rp = salesRow_(shp, hp, id);
      if (op === 'del') { if (rp) shp.deleteRow(rp); return { ok: true }; }
      if (!clip(it.name)) return { ok: false, error: 'Type their name.' };
      var co = sales_().cos.filter(function (c) { return c.id === it.co; })[0];
      shp.getRange(rp || firstEmpty_(shp, ['id', 'name']), 1, 1, hp.length).setValues([hp.map(function (h) {
        return { id: id, name: clip(it.name, 120), role: clip(it.role, 80), gc: co ? co.name : '', phone: clip(it.phone, 40), email: clip(it.email, 120), notes: clip(it.notes, 1000) }[h] || ''; })]);
      return { ok: true };
    }
    return { ok: false, error: 'Unknown change.' };
  }
}
// A new bid invite from someone's Invite reader. Skips one already here (same email, or same project and GC).
function saveInvite_(b, me) {
  var ss = SpreadsheetApp.getActive(), tz = ss.getSpreadsheetTimeZone(), it = b.item || {};
  var clip = function (v, n) { return String(v === undefined || v === null ? '' : v).trim().slice(0, n || 300); };
  var name = clip(it.name, 200), key = clip(it.key, 120); if (!name) return { ok: false, error: 'No project name.' };
  var norm = function (x) { return String(x || '').toLowerCase().replace(/[^a-z0-9]/g, ''); };
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, error: 'Busy. Try again.' };
  try {
    var S = sales_(), gcName = clip(it.gc, 120), word = norm(gcName.split(/[\s,]+/)[0]);
    var co = S.cos.filter(function (c) { return norm(c.name) === norm(gcName) || (word.length > 3 && norm(c.name).indexOf(word) === 0); })[0];
    if (!co && gcName) { co = { id: 'c' + Utilities.getUuid().slice(0, 8), name: gcName.replace(/,?\s+(inc\.?|llc|company llc|co\.?)$/i, ''), kind: 'GC', terms: {} }; var r1 = salesWrite_(ss, 'co', 'put', co.id, co, clip); if (!r1.ok) return r1; S = sales_(); }
    var same = S.bids.filter(function (x) { return (key && x.key === key) || (norm(x.name) === norm(name) && (x.to || []).some(function (t) { return co && t.co === co.id; })); })[0];
    if (same) return { ok: true, added: false };
    var person = null;
    if (co && clip(it.email)) person = S.people.filter(function (p) { return p.email && p.email.toLowerCase() === clip(it.email).toLowerCase(); })[0];
    if (co && !person && clip(it.email)) { person = { id: 'p' + Utilities.getUuid().slice(0, 8), name: clip(it.from, 80) || clip(it.email), role: 'Estimator', co: co.id, email: clip(it.email, 120), phone: clip(it.phone, 40) }; salesWrite_(ss, 'person', 'put', person.id, person, clip); }
    var day = function (v) { v = clip(v, 10); return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ''; };
    var bid = { id: 'b' + Utilities.getUuid().slice(0, 8), name: name, stage: 'new', to: co ? [{ co: co.id, contact: person ? person.id : '', st: 'bid', sent: '' }] : [], address: clip(it.address, 300),
      type: '', pw: !!it.pw, due: day(it.due), dueTime: clip(it.dueTime, 20), walk: day(it.walk), walkNote: clip(it.walkNote, 80), amount: 0, alts: [], addenda: 0, chk: {},
      scope: '', notes: clip(it.note, 600), mail: /^https:\/\/mail\.google\.com\//.test(clip(it.mail, 300)) ? clip(it.mail, 300) : '', got: day(it.got) || Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd'), gotBy: me, key: key };
    var cosById = {}; S.cos.forEach(function (c) { cosById[c.id] = c; });
    putBid_(ss, bid, cosById);
    return { ok: true, added: true };
  } finally { lock.releaseLock(); }
}

// Each person's own app settings that should follow them between computers: page layouts (box order, column widths)
// and pinned jobs. Kept as one small JSON value per person in the script's properties, never in the sheet.
function prefs_(me) { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('prefs|' + me) || 'null'); } catch (e) { return null; } }
function savePrefs_(b, me) {
  var p = b.prefs; if (!p || typeof p !== 'object') return { ok: false, error: 'Nothing to save.' };
  var json = JSON.stringify({ t: Number(p.t) || Date.now(), lay: p.lay || {}, fr: p.fr || {}, pins: (p.pins || []).slice(0, 40), x: p.x && typeof p.x === 'object' ? p.x : {} });
  if (json.length > 8000) return { ok: false, error: 'Too big to save.' };
  var cur = prefs_(me); if (cur && cur.t > (Number(p.t) || 0)) return { ok: true, prefs: cur };  // a newer copy from another computer wins
  PropertiesService.getScriptProperties().setProperty('prefs|' + me, json);
  return { ok: true };
}
