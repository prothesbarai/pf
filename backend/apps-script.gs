// Salary & PF Manager backend (v2: password login + session token)
// Paste in Google Sheet > Extensions > Apps Script.
//
// First time: choose "setup" in the function dropdown above and click Run (grant permissions). No other function needs to be run.
// After changing this code: Deploy > Manage deployments > Edit > Version: New version > Deploy.
//
// The password lives in the sheet's "Login" tab (cell B2). Edit that cell to change it.
//
// ENCRYPTION: every data cell in Profile / Increments / Records is stored as ciphertext (encrypted in the browser).
// The secret key is typed by you in the app. It is never sent to this script and never stored in the sheet.
// The "Vault" tab only holds the data key locked with your secret key, so nothing in this sheet can be read without it.

const SESSION_DAYS = 30;     // server-side session limit
const MAX_FAILS = 5;         // failed attempts before a lockout
const LOCK_MINUTES = 5;      // lockout duration in minutes
const UNDO_HOURS = 24;       // a salary record can only be undone this long after it was saved
const DEFAULT_PASSWORD = 'ChangeMe@123';   // initial password: change it in the Login tab

const T = {
  Profile:    [['Key', 'Value'], null],
  Increments: [['Effective From', 'Gross', 'Basic', 'House Rent', 'Medical', 'Conveyance', 'Others', 'Increment Amount', 'Note', 'Designation'], 'A:A'],
  Records:    [['Month', 'Pay Date', 'Gross', 'Basic', 'House Rent', 'Medical', 'Conveyance', 'Others',
                'Employee PF', 'Company PF', 'Net Salary', 'Cum Employee PF', 'Cum Company PF', 'Cum Total PF', 'Recorded At'], 'A:B']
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
    t.getRange(1, 1, t.getMaxRows(), t.getMaxColumns()).setNumberFormat('@'); // ciphertext and dates stay plain text
  } else if (t.getLastRow() === 0 || String(t.getRange(1, 1).getValue()).trim() !== T[name][0][0]) {
    // restore the header row if it was deleted, otherwise the first data row would be lost
    t.insertRowBefore(1);
    t.getRange(1, 1, 1, T[name][0].length).setValues([T[name][0]]).setFontWeight('bold');
  }
  if (name === 'Records' && String(t.getRange(1, 15).getValue()).trim() !== 'Recorded At') {
    t.getRange(1, 15).setValue('Recorded At').setFontWeight('bold');   // older sheets: add the new column
    t.getRange('O:O').setNumberFormat('@');
  }
  if (name === 'Increments' && !t.getRange(1, 10).getValue()) t.getRange(1, 10).setValue('Designation').setFontWeight('bold');
  return t;
}

function plansTab_() {
  const ss = SpreadsheetApp.getActive();
  let t = ss.getSheetByName('Plans');
  if (!t) {
    t = ss.insertSheet('Plans');
    t.getRange('A:D').setNumberFormat('@');
    t.getRange(1, 1, 3, 4).setValues([['ID', 'Name', 'Employee %', 'Company %'], ['7', 'Head Office 7% + 7%', '7', '7'], ['10', 'Others 10% + 10%', '10', '10']]);
  }
  return t;
}

// Salary % options for the calculator. Add or edit rows in the "Structures" tab. Others = whatever is left up to 100%.
function structTab_() {
  const ss = SpreadsheetApp.getActive();
  let t = ss.getSheetByName('Structures');
  if (!t) {
    t = ss.insertSheet('Structures');
    t.getRange('A:F').setNumberFormat('@');
    t.getRange(1, 1, 4, 6).setValues([['ID', 'Name', 'Basic %', 'House Rent %', 'Medical %', 'Conveyance %'],
      ['s60', 'Standard', '60', '30', '6', '3'], ['s50', 'Balanced', '50', '30', '10', '5'], ['s40', 'Allowance heavy', '40', '35', '10', '8']]);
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

function getSetting_(label, tab) {
  const rows = (tab || loginTab_()).getDataRange().getDisplayValues();
  for (let i = 1; i < rows.length; i++) if (String(rows[i][0]).trim() === label) return String(rows[i][1]).trim();
  return '';
}

function setSetting_(label, val, tab) {
  const t = tab || loginTab_(), rows = t.getDataRange().getDisplayValues();
  for (let i = 1; i < rows.length; i++) if (String(rows[i][0]).trim() === label) { t.getRange(i + 1, 2).setNumberFormat('@').setValue(val); return }
  const r = rows.length > 2 && !String(rows[2][0]).trim() ? 3 : t.getLastRow() + 1;   // use the empty row 3 if it is free
  t.getRange(r, 1, 1, 2).setNumberFormat('@').setValues([[label, val]]);
}

const getPassword_ = () => getSetting_('Password');
const setPassword_ = pw => setSetting_('Password', pw);

/* ---------- encryption vault: the wrapped data key lives in its own tab ---------- */
function vaultTab_() {
  const ss = SpreadsheetApp.getActive();
  let t = ss.getSheetByName('Vault');
  if (!t) {
    t = ss.insertSheet('Vault');
    t.getRange('A:B').setNumberFormat('@');
    t.getRange('A1:B1').setValues([['Item', 'Value']]).setFontWeight('bold');
    t.getRange('A2').setValue('Wrapped data key');
    t.getRange('A4').setValue('Do not edit or delete. This is your data key, locked with your secret key. Without it your data can never be read again.');
    t.setColumnWidth(1, 150); t.setColumnWidth(2, 260);
  }
  return t;
}
const getVault_ = () => String(vaultTab_().getRange('B2').getDisplayValue() || '').trim();
const setVault_ = v => vaultTab_().getRange('B2').setNumberFormat('@').setValue(v);

// Always reads live from the Sheet, so manual edits appear in the app immediately.
function allJson_() {
  const o = {};
  for (const n in T) o[n] = tab_(n).getDataRange().getDisplayValues();   // the Login tab is never sent to the client
  o.Plans = plansTab_().getDataRange().getDisplayValues();
  o.Structures = structTab_().getDataRange().getDisplayValues();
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
    const o = all_(); o.vault = getVault_(); o.token = newSession_(); return o;   // ciphertext + locked data key only
  }
  F.n++;
  if (F.n >= MAX_FAILS) { F.until = now + LOCK_MINUTES * 60000; F.n = 0 }
  props_().setProperty('FAILS', JSON.stringify(F));
  return F.until > now ? { error: 'LOCKED', wait: LOCK_MINUTES } : { error: 'BAD_PASSWORD', left: MAX_FAILS - F.n };
}

/* ---------- web app ---------- */
function siteTab_() {
  const ss = SpreadsheetApp.getActive();
  let t = ss.getSheetByName('Site');
  if (!t) {
    t = ss.insertSheet('Site');
    t.getRange('A:B').setNumberFormat('@');
    t.getRange('A1:B1').setValues([['Key', 'Value']]).setFontWeight('bold');
  }
  return t;
}

function doGet(e) {
  // public: only the company name, so the login screen can show it
  if (e && e.parameter && e.parameter.site) return out_({ company: getSetting_('Company', siteTab_()) });
  const tok = e && e.parameter && e.parameter.token;
  if (!validToken_(tok)) return out_({ error: 'AUTH' });
  const o = all_(); o.vault = getVault_();
  return out_(o);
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
    } else if (p.a === 'vault') {
      // compare-and-swap: only replace the vault the browser actually opened (stops two devices overwriting each other)
      const d = p.data || {};
      if (!/^v[12]\./.test(String(d.vault || ''))) return out_({ error: 'BAD_REQUEST' });
      if (getVault_() !== String(d.base || '')) return out_({ error: 'VAULT_CHANGED' });
      setVault_(d.vault);
    } else if (p.a === 'migrate') {
      // one-time: replace old plain rows with their encrypted version (only allowed once a vault exists)
      if (!getVault_()) return out_({ error: 'BAD_REQUEST' });
      const d = p.data || {};
      Object.keys(T).forEach(n => {
        if (!Array.isArray(d[n])) return;
        const t = tab_(n), w = T[n][0].length, last = t.getLastRow();
        if (last > 1) t.getRange(2, 1, last - 1, w).clearContent();
        const rows = d[n].map(r => { const x = r.slice(0, w); while (x.length < w) x.push(''); return x });
        if (rows.length) t.getRange(2, 1, rows.length, w).setNumberFormat('@').setValues(rows);
      });
    } else if (p.a === 'cms') {
      const d = p.data || {};
      setSetting_('Company', String(d.company || '').trim(), siteTab_());
      const t = plansTab_(), rows = d.plans || [];
      if (rows.length) {
        t.clear();
        t.getRange('A:D').setNumberFormat('@');
        t.getRange(1, 1, rows.length + 1, 4).setValues([['ID', 'Name', 'Employee %', 'Company %']].concat(rows));
      }
    } else if (p.a === 'profile') {
      const t = tab_('Profile');
      t.clear();
      t.getRange('A:B').setNumberFormat('@');
      t.appendRow(['Key', 'Value']);
      Object.keys(p.data).forEach(k => t.appendRow([k, p.data[k]]));
    } else if (p.a === 'inc') {
      tab_('Increments').appendRow(p.data);
    } else if (p.a === 'rec') {
      const row = (p.data || []).slice(0, 14);
      row.push(String(Date.now()));                  // server-side timestamp, used for the undo window
      tab_('Records').appendRow(row);
    } else if (p.a === 'undo') {
      const t = tab_('Records'), n = t.getLastRow();
      if (n > 1) {
        const at = Number(t.getRange(n, 15).getValue());
        if (!at || Date.now() - at > UNDO_HOURS * 3600000) return out_({ error: 'UNDO_EXPIRED' });
        t.deleteRow(n);
      }
    }
    bust_(); mark_(p.id);
    return out_({ ok: true });
  } finally {
    lock.releaseLock();
  }
}

// Run this once from the editor: it creates the tabs, sets the password and requests permissions.
function setup() {
  Object.keys(T).forEach(n => {
    const t = tab_(n);
    t.getRange(1, 1, t.getMaxRows(), t.getMaxColumns()).setNumberFormat('@');   // make sure ciphertext is never reinterpreted as a number/date
  });
  loginTab_(); vaultTab_(); plansTab_(); siteTab_(); structTab_();
  Logger.log('OK: Profile, Increments, Records, Login and Vault tabs are ready. Password: Login tab B2 (default: ' + DEFAULT_PASSWORD + '). Your secret key is typed in the app and is not stored anywhere.');
}
