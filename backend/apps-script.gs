// Salary & PF Manager backend (v2: password login + session token)
// Paste in Google Sheet > Extensions > Apps Script.
//
// First time: choose "setup" in the function dropdown above and click Run (grant permissions). No other function needs to be run.
// After changing this code: Deploy > Manage deployments > Edit > Version: New version > Deploy.
//
// The password lives in the sheet's "Login" tab (cell B2). Edit that cell to change it.

const SESSION_DAYS = 30;     // server-side session limit
const MAX_FAILS = 5;         // failed attempts before a lockout
const LOCK_MINUTES = 5;      // lockout duration in minutes
const DEFAULT_PASSWORD = 'ChangeMe@123';   // initial password: change it in the Login tab

const T = {
  Profile:    [['Key', 'Value'], null],
  Increments: [['Effective From', 'Gross', 'Basic', 'House Rent', 'Medical', 'Conveyance', 'Others', 'Increment Amount', 'Note'], 'A:A'],
  Records:    [['Month', 'Pay Date', 'Gross', 'Basic', 'House Rent', 'Medical', 'Conveyance', 'Others',
                'Employee PF', 'Company PF', 'Net Salary', 'Cum Employee PF', 'Cum Company PF', 'Cum Total PF'], 'A:B']
};

// Functions ending in an underscore are private and do not appear in the Run dropdown.
function tab_(name) {
  if (!T[name]) throw new Error('Unknown tab: ' + name);
  const ss = SpreadsheetApp.getActive();
  let t = ss.getSheetByName(name);
  if (!t) {
    t = ss.insertSheet(name);
    t.appendRow(T[name][0]);
    t.getRange(1, 1, 1, T[name][0].length).setFontWeight('bold');
    if (T[name][1]) t.getRange(T[name][1]).setNumberFormat('@'); // keep month/date as text
    if (name === 'Profile') t.getRange('A:B').setNumberFormat('@');
  } else if (t.getLastRow() === 0 || String(t.getRange(1, 1).getValue()).trim() !== T[name][0][0]) {
    // restore the header row if it was deleted, otherwise the first data row would be lost
    t.insertRowBefore(1);
    t.getRange(1, 1, 1, T[name][0].length).setValues([T[name][0]]).setFontWeight('bold');
  }
  return t;
}

function loginTab_() {
  const ss = SpreadsheetApp.getActive();
  let t = ss.getSheetByName('Login');
  if (!t) {
    t = ss.insertSheet('Login');
    t.getRange('A:B').setNumberFormat('@');
    t.getRange('A1:B1').setValues([['Setting', 'Value']]).setFontWeight('bold');
    t.getRange('A2:B2').setValues([['Password', DEFAULT_PASSWORD]]);
    t.getRange('A4').setValue('Note: enter your password in B2. Do not share this tab.');
    t.setColumnWidth(1, 120); t.setColumnWidth(2, 260);
  }
  return t;
}

function getPassword_() {
  const rows = loginTab_().getDataRange().getDisplayValues();
  for (let i = 1; i < rows.length; i++) if (String(rows[i][0]).trim() === 'Password') return String(rows[i][1]).trim();
  return '';
}

function setPassword_(pw) {
  const t = loginTab_(), rows = t.getDataRange().getDisplayValues();
  for (let i = 1; i < rows.length; i++) if (String(rows[i][0]).trim() === 'Password') { t.getRange(i + 1, 2).setNumberFormat('@').setValue(pw); return }
  t.appendRow(['Password', pw]);
}

// Always reads live from the Sheet, so manual edits appear in the app immediately.
function allJson_() {
  const o = {};
  for (const n in T) o[n] = tab_(n).getDataRange().getDisplayValues();   // the Login tab is never sent to the client
  return JSON.stringify(o);
}
function all_() { return JSON.parse(allJson_()) }
function bust_() {}   // kept for compatibility: there is no data cache any more
// the same op sent twice (slow network / retry) is only written once
function seen_(id) { return !!id && !!CacheService.getScriptCache().get('op_' + id) }
function mark_(id) { if (id) CacheService.getScriptCache().put('op_' + id, '1', 21600) }

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- sessions + brute-force guard ---------- */
const props_ = () => PropertiesService.getScriptProperties();
function readJson_(k, d) { try { return JSON.parse(props_().getProperty(k)) || d } catch (e) { return d } }

function sessions_() {
  const s = readJson_('SESSIONS', {}), now = Date.now();
  Object.keys(s).forEach(k => { if (s[k] < now) delete s[k] });
  return s;
}
function newSession_() {
  const s = sessions_(), keys = Object.keys(s);
  if (keys.length >= 20) delete s[keys.sort((a, b) => s[a] - s[b])[0]];
  const tok = Utilities.getUuid() + Utilities.getUuid().replace(/-/g, '');
  s[tok] = Date.now() + SESSION_DAYS * 864e5;
  props_().setProperty('SESSIONS', JSON.stringify(s));
  return tok;
}
function validToken_(tok) { return !!tok && sessions_()[tok] > Date.now() }
function dropSession_(tok) { const s = sessions_(); delete s[tok]; props_().setProperty('SESSIONS', JSON.stringify(s)) }
function keepOnly_(tok) { const s = sessions_(), n = {}; if (s[tok]) n[tok] = s[tok]; props_().setProperty('SESSIONS', JSON.stringify(n)) }

function login_(pw) {
  const F = readJson_('FAILS', { n: 0, until: 0 }), now = Date.now();
  if (F.until > now) return { error: 'LOCKED', wait: Math.ceil((F.until - now) / 60000) };
  const real = getPassword_();
  if (real && String(pw || '').trim() === real) {
    props_().setProperty('FAILS', JSON.stringify({ n: 0, until: 0 }));
    const o = all_(); o.token = newSession_(); return o;
  }
  F.n++;
  if (F.n >= MAX_FAILS) { F.until = now + LOCK_MINUTES * 60000; F.n = 0 }
  props_().setProperty('FAILS', JSON.stringify(F));
  return F.until > now ? { error: 'LOCKED', wait: LOCK_MINUTES } : { error: 'BAD_PASSWORD', left: MAX_FAILS - F.n };
}

/* ---------- web app ---------- */
function doGet(e) {
  const tok = e && e.parameter && e.parameter.token;
  if (!validToken_(tok)) return out_({ error: 'AUTH' });
  return ContentService.createTextOutput(allJson_()).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  let p;
  try { p = JSON.parse(e.postData.contents) } catch (err) { return out_({ error: 'BAD_REQUEST' }) }
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (p.a === 'login') return out_(login_(p.password));
    if (!validToken_(p.token)) return out_({ error: 'AUTH' });

    if (p.a === 'logout') { dropSession_(p.token); return out_({ ok: true }) }
    if (seen_(p.id)) return out_({ ok: true, dup: true });
    if (p.a === 'passwd') {
      const d = p.data || {};
      if (String(d.old || '').trim() !== getPassword_()) return out_({ error: 'BAD_PASSWORD', left: -1 });
      const np = String(d.new || '').trim();
      if (np.length < 6) return out_({ error: 'WEAK' });
      setPassword_(np);
      keepOnly_(p.token);          // all other devices are logged out
      return out_({ ok: true });
    } else if (p.a === 'profile') {
      const t = tab_('Profile');
      t.clear();
      t.getRange('A:B').setNumberFormat('@');
      t.appendRow(['Key', 'Value']);
      Object.keys(p.data).forEach(k => t.appendRow([k, p.data[k]]));
    } else if (p.a === 'inc') {
      tab_('Increments').appendRow(p.data);
    } else if (p.a === 'rec') {
      tab_('Records').appendRow(p.data);
    } else if (p.a === 'undo') {
      const t = tab_('Records');
      if (t.getLastRow() > 1) t.deleteRow(t.getLastRow());
    }
    bust_(); mark_(p.id);
    return out_({ ok: true });
  } finally {
    lock.releaseLock();
  }
}

// Run this once from the editor: it creates the tabs, sets the password and requests permissions.
function setup() {
  Object.keys(T).forEach(n => tab_(n));
  loginTab_();
  Logger.log('OK: Profile, Increments, Records and Login tabs are ready. Password: "Login" tab, cell B2 (default: ' + DEFAULT_PASSWORD + ')');
}
