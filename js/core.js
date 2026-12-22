/* Shared logic: storage, API, PF calculation, navigation. Loaded on every page. */
(function () {
  const C = window.CONFIG;
  const $ = id => document.getElementById(id);
  const MASK = "\u2022\u2022\u2022\u2022\u2022\u2022";   // shown instead of every value while the data is locked
  const fmt = n => isLocked() ? MASK : Math.round(n).toLocaleString("en-IN");
  const num = v => parseFloat(String(v || "0").replace(/,/g, "")) || 0;
  const LS = {
    get(k) { try { return localStorage.getItem(k) } catch (e) { return null } },
    set(k, v) { try { localStorage.setItem(k, v) } catch (e) {} },
    del(k) { try { localStorage.removeItem(k) } catch (e) {} }
  };
  const S = { P: {}, INC: [], REC: [] };
  const PAGE = 25;   // rows per page for history lists

  /* ---------- helpers ---------- */
  const pad = n => String(n).padStart(2, "0");
  const ym = d => d.getFullYear() + "-" + pad(d.getMonth() + 1);
  const iso = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  const mName = s => { if (isLocked()) return "\u2022\u2022\u2022\u2022\u2022"; const [y, m] = s.split("-"); return new Date(y, m - 1, 1).toLocaleString("en-GB", { month: "short", year: "numeric" }) };
  const nextM = s => { let [y, m] = s.split("-").map(Number); m++; if (m > 12) { m = 1; y++ } return y + "-" + pad(m) };
  // Payday and the salary split live in the encrypted Profile once the person has saved them (Settings / first-run setup).
  // CONFIG.PAYDAY / CONFIG.SPLIT are only the starting suggestion shown before that first save.
  const paydayNum = () => { const n = +S.P.payday; return (n >= 1 && n <= 28) ? n : C.PAYDAY };
  const splitPct = () => { const s = String(S.P.split || "").split(",").map(Number); return (s.length === 4 && s.every(x => x >= 0)) ? s.map(x => x / 100) : C.SPLIT };
  const payDate = s => { const [y, m] = nextM(s).split("-").map(Number); return new Date(y, m - 1, paydayNum()) };
  // Splits gross into components. If a custom basic is given, the rest is shared
  // between house rent, medical, conveyance and others in the same ratio as the saved split.
  function split(g, basic) {
    const SP = splitPct();
    if (basic > 0 && basic < g) {
      const rest = g - basic, t = 1 - SP[0];
      const h = Math.round(rest * SP[1] / t), m = Math.round(rest * SP[2] / t), v = Math.round(rest * SP[3] / t);
      return { gross: g, basic, hr: h, med: m, conv: v, oth: g - basic - h - m - v };
    }
    const a = SP.map(p => Math.round(g * p));
    return { gross: g, basic: a[0], hr: a[1], med: a[2], conv: a[3], oth: g - a[0] - a[1] - a[2] - a[3] };
  }

  /* ---------- session / storage ---------- */
  // MEM holds the decrypted tabs (memory only). localStorage only ever receives the encrypted copy.
  let MEM = null, pseq = 0;
  async function persist(d) {
    const n = ++pseq;
    try { const e = await Vault.encTabs(d); if (n === pseq) LS.set("spf.cache", JSON.stringify(e)) } catch (e) {}
  }
  const saveCache = d => { MEM = d; LS.set("spf.cacheAt", String(Date.now())); persist(d) };
  const readCache = () => MEM;
  const cacheAge = () => Date.now() - (+LS.get("spf.cacheAt") || 0);
  const ERR = { BAD_PASSWORD: "Incorrect password. Please try again.", WEAK: "The new password must be at least 6 characters.", BAD_REQUEST: "The request was invalid. Reload the page and try again.", AUTH: "Your session has expired. Please log in again.", UNDO_EXPIRED: "A record can only be undone within 24 hours of saving it.",
    NO_KEY: "Enter your secret key.",
    KEY_MISMATCH: "That secret key is wrong. If you started a new key today, open \u201cSwitching to a new key?\u201d and also enter your previous key.",
    WEAK_KEY: "Your secret key must be at least 6 characters.",
    VAULT_CHANGED: "Your key was changed on another device. Refresh and try again.",
    LOCKED_VAULT: "Your data is locked. Click Decrypt first." };
  function logout() {
    const t = Auth.token();
    try { if (t && C.URL) fetch(C.URL, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ token: t, a: "logout" }), keepalive: true }).catch(() => {}) } catch (e) {}
    Auth.clear(); LS.del("spf.q"); App.go("login", { replace: true, force: true });
  }

  /* ---------- API ---------- */
  function checkUrl() {
    if (!C.URL || C.URL.includes("/macros/library/"))
      throw new Error("CONFIG.URL in js/config.js is a Library URL. Deploy the script as a Web app and use the .../exec URL instead.");
  }
  async function call(url, opt) {
    let r;
    try { r = await fetch(url, opt) } catch (e) { const er = new Error("Could not reach the server. Check your internet connection, the URL and that the deployment access is set to Anyone."); er.net = true; throw er }
    let j;
    try { j = await r.json() } catch (e) { const er = new Error("The server returned an unexpected response. Make sure the URL is the Web app (.../exec) and that you deployed the latest version."); er.net = true; throw er }
    if (j.error) {
      const er = new Error(j.error === "LOCKED" ? "Too many failed attempts. Try again in " + j.wait + " minute" + (j.wait == 1 ? "" : "s") + "." : (ERR[j.error] || j.error));
      er.code = j.error; er.auth = j.error === "AUTH"; er.left = j.left; throw er;
    }
    return j;
  }
  const post = (body, extra) => call(C.URL, Object.assign({ method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(body) }, extra || {}));
  const codeErr = code => Object.assign(new Error(ERR[code] || code), { code });
  const nice = e => (e && e.code && ERR[e.code] && e.message === e.code) ? codeErr(e.code) : e;   // give Vault errors a readable message

  /* The server only ever sends ciphertext + the wrapped data key. Without your secret key the app stays locked and the
     browser cache holds nothing but ciphertext. */
  const isLocked = () => !Vault.ready();
  function store(j) {                                    // keep the encrypted copy as-is
    const tabs = Object.assign({}, j); delete tabs.vault; delete tabs.token;
    LS.set("spf.vault", j.vault || ""); LS.set("spf.cache", JSON.stringify(tabs)); LS.set("spf.cacheAt", String(Date.now()));
    return tabs;
  }
  async function decryptAndSave(tabs) {                  // returns the plain tabs, or null if the key in this browser does not fit
    let plain;
    try { plain = await Vault.decTabs(tabs) } catch (e) { Vault.forget(); MEM = null; return null }
    if (Vault.hasPlain(tabs) && !readQ().length) {       // one time: encrypt rows that are still plain in the sheet
      try {
        const e = await Vault.encTabs(plain), body = {};
        Object.keys(e).forEach(n => body[n] = e[n].slice(1));
        await post({ token: Auth.token(), a: "migrate", data: body });
      } catch (e) {}                                     // retried on the next sync
    }
    saveCache(plain); return plain;
  }
  async function login(pw) {
    checkUrl();
    const j = await post({ a: "login", password: pw });
    Auth.start(j.token); Vault.forget(); MEM = null; LS.del("spf.q");
    store(j);                                            // every login starts locked
    return null;
  }
  async function pull() {                                // plain tabs when unlocked, null when locked
    checkUrl();
    const j = await call(C.URL + "?token=" + encodeURIComponent(Auth.token()));
    const tabs = store(j);
    return isLocked() ? null : decryptAndSave(tabs);
  }
  // Decrypt with the secret key typed by the user. `prev` is only needed when switching to a new key.
  async function unlock(key, prev) {
    checkUrl();
    const j = await call(C.URL + "?token=" + encodeURIComponent(Auth.token()));
    const tabs = store(j);
    let up; try { up = await Vault.unlock({ key, prev, vault: j.vault || "" }) } catch (e) { throw nice(e) }
    if (up) { await post({ token: Auth.token(), a: "vault", data: { vault: up.vault, base: up.base } }); LS.set("spf.vault", up.vault); up.commit() }
    const plain = await decryptAndSave(tabs);
    if (!plain) throw codeErr("KEY_MISMATCH");
    return plain;
  }
  async function changeKey(nk) {                         // while unlocked
    checkUrl();
    let v; try { v = await Vault.rewrap(nk) } catch (e) { throw nice(e) }
    await post({ token: Auth.token(), a: "vault", data: { vault: v, base: LS.get("spf.vault") || "" } });
    LS.set("spf.vault", v);
  }
  // While locked the whole UI still renders, but from placeholder data and with every value masked (see fmt / mName).
  function ingestDummy() {
    const o = "\u2022\u2022\u2022\u2022\u2022\u2022", r = (m, k) => ({ m, date: o, gross: 100000, basic: 60000, hr: 30000, med: 6000, conv: 3000, oth: 1000, emp: 4200, co: 4200, net: 95800, ce: 4200 * k, cc: 4200 * k, ct: 8400 * k, at: 0 });
    S.P = { name: o, empid: o, designation: o, company: "", pf: "7", join: "" };
    S.INC = [{ from: "2026-01", gross: 95000, basic: 57000, hr: 28500, med: 5700, conv: 2850, oth: 950, amt: 0, note: o },
             { from: "2026-02", gross: 100000, basic: 60000, hr: 30000, med: 6000, conv: 3000, oth: 1000, amt: 5000, note: o }];
    S.REC = [r("2026-01", 1), r("2026-02", 2), r("2026-03", 3)];
  }
  function lock() { Vault.forget(); MEM = null; ingestDummy() }
  const lockInfo = () => ({ create: !LS.get("spf.vault") });   // no vault yet = first time: the user creates a secret key

  /* Offline-first write queue: the UI updates instantly and the Sheet is written in the background */
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const readQ = () => { try { return JSON.parse(LS.get("spf.q")) || [] } catch (e) { return [] } };
  const writeQ = q => LS.set("spf.q", JSON.stringify(q));
  let flushing = null, retryT = null;
  function flush() {
    if (flushing) return flushing;
    flushing = (async () => {
      let sent = 0, ok = true;
      try {
        while (readQ().length) {
          const op = readQ()[0];
          if (!sent) UI.toast("Saving...", "busy");
          try { await post({ token: Auth.token(), a: op.a, data: op.data, id: op.id }, { keepalive: true }) }
          catch (e) {
            if (e.auth) { writeQ([]); Auth.toLogin(); return }
            if (e.net) { ok = false; UI.toast("You are offline. Changes will sync when you reconnect.", "err"); clearTimeout(retryT); retryT = setTimeout(flush, 6000); break }
            writeQ(readQ().slice(1)); LS.del("spf.cacheAt"); UI.toast(e.message, "err"); ok = false; continue;   // server rejected this op: drop it and continue
          }
          writeQ(readQ().slice(1)); sent++;
        }
        if (sent && ok) { LS.set("spf.cacheAt", String(Date.now())); UI.toast("Saved", "ok") }
      } finally { flushing = null }
    })();
    return flushing;
  }
  window.addEventListener("online", () => { if (readQ().length) flush() });

  function applyOp(D, a, data) {
    if (a == "profile") D.Profile = [["Key", "Value"], ...Object.entries(data)];
    if (a == "inc") D.Increments.push(data);
    if (a == "rec") D.Records.push(data.concat([String(Date.now())]));   // same shape as the server row (adds Recorded At)
    if (a == "undo" && D.Records.length > 1) D.Records.pop();
    return D;
  }
  async function api(a, data) {
    checkUrl();
    if (a != "passwd" && isLocked()) throw codeErr("LOCKED_VAULT");
    if (a == "passwd" || a == "cms") {                       // password changes must be verified by the server
      UI.show(a == "cms" ? "Saving company settings" : "Updating password");
      try { await post({ token: Auth.token(), a, data }); return true } finally { UI.hide() }
    }
    let D = readCache();
    if (!D) D = await pull();
    if (!D) throw codeErr("LOCKED_VAULT");
    if (a == "undo") { ingest(D); if (!canUndo()) throw Object.assign(new Error(ERR.UNDO_EXPIRED), { code: "UNDO_EXPIRED" }) }
    let sealed; try { sealed = await Vault.encOp(a, data) } catch (e) { throw nice(e) }   // the queued copy is ciphertext
    D = applyOp(JSON.parse(JSON.stringify(D)), a, data); saveCache(D);
    writeQ(readQ().concat([{ id: uid(), a, data: sealed }]));
    flush();
    return D;
  }

  /* ---------- state ---------- */
  function ingest(d) {
    S.PLANS = (d.Plans || []).slice(1).filter(r => r[0]).map(r => ({ id: String(r[0]), name: r[1], emp: num(r[2]), co: num(r[3]) }));
    S.P = {}; (d.Profile || []).slice(1).forEach(r => S.P[r[0]] = r[1]);
    S.INC = (d.Increments || []).slice(1).filter(r => r[0]).map(r => ({ from: r[0], gross: num(r[1]), basic: num(r[2]), hr: num(r[3]), med: num(r[4]), conv: num(r[5]), oth: num(r[6]), amt: num(r[7]), note: r[8] || "", des: r[9] || "" })).sort((a, b) => a.from.localeCompare(b.from));
    S.REC = (d.Records || []).slice(1).filter(r => r[0]).map(r => ({ m: r[0], date: r[1], gross: num(r[2]), basic: num(r[3]), hr: num(r[4]), med: num(r[5]), conv: num(r[6]), oth: num(r[7]), emp: num(r[8]), co: num(r[9]), net: num(r[10]), ce: num(r[11]), cc: num(r[12]), ct: num(r[13]), at: num(r[14]) }));
  }
  const structFor = m => { let c = null; S.INC.forEach(r => { if (r.from <= m) c = r }); if (!c) return null;
    // use the saved breakdown (custom basic); fall back to the default split for rows without one
    return c.basic > 0 && (c.hr || c.med || c.conv || c.oth) ? { gross: c.gross, basic: c.basic, hr: c.hr, med: c.med, conv: c.conv, oth: c.oth } : split(c.gross);
  };
  // A salary record can only be undone for 24 hours after it was saved (rows without a timestamp are locked).
  const UNDO_MS = 24 * 3600 * 1000;
  const undoLeft = () => { const l = S.REC[S.REC.length - 1]; return l && l.at > 0 ? Math.max(0, UNDO_MS - (Date.now() - l.at)) : 0 };
  const canUndo = () => undoLeft() > 0;
  const plans = () => S.PLANS && S.PLANS.length ? S.PLANS : [{ id: "7", name: "Head Office 7% + 7%", emp: 7, co: 7 }, { id: "10", name: "Others 10% + 10%", emp: 10, co: 10 }];
  const plan = () => plans().find(p => p.id === String(S.P.pf || "7")) || plans()[0];
  const pct = () => plan().emp / 100, coPct = () => plan().co / 100;
  const designation = () => { const m = ym(new Date()); return S.INC.reduce((d, r) => r.des && r.from <= m ? r.des : d, S.P.designation || ""); };
  const last = () => S.REC[S.REC.length - 1] || { ce: 0, cc: 0, ct: 0 };
  function pending() {
    if (!S.INC.length) return [];
    const cm = ym(new Date()), done = new Set(S.REC.map(r => r.m)), out = [];
    let s = S.INC[0].from;
    while (s < cm) { if (!done.has(s)) out.push(s); s = nextM(s) }
    return out;
  }
  const nextMonth = () => S.REC.length ? nextM(S.REC[S.REC.length - 1].m) : (S.INC[0] ? S.INC[0].from : ym(new Date()));

  /* ---------- helpers for the UI ---------- */
  const esc = t => String(t == null ? "" : t).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const titleCase = t => String(t || "").toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
  const ICON = {
    home: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    increment: '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>',
    records: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    pf: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',
    calc: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01"/>',
    settings: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
    logout: '<path d="M9 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4M16 8l4 4-4 4M20 12H9"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    inbox: '<path d="M4 13l2-7a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1l2 7v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/><path d="M4 13h4l1 2h6l1-2h4"/>'
  };

  // The 3/5-year company-share clock runs from when PF itself started (your first recorded salary month),
  // never from your employee joining date — the two can be different, and must never be mixed up.
  const pfStartDate = () => S.INC[0] ? new Date(S.INC[0].from + "-01") : null;
  // Countdown card for a PF milestone: months left, big value, progress.
  const msCard = (title, big, note, done, need) => `<div class="ms${done >= need ? " ok" : ""}"><p>${title}</p><b>${big}</b><div class="msbar"><i style="width:${Math.min(100, done / need * 100)}%"></i></div><p>${note}</p></div>`;
  function countdown(start, done) {
    return `<div class="msgrid">${[[36, 3, 50], [60, 5, 100]].map(([need, y, sh]) => {
      const left = Math.max(0, need - done), on = new Date(start.getFullYear(), start.getMonth() + need, 1).toLocaleString("en-GB", { month: "long", year: "numeric" });
      return msCard(`${y} years, ${sh}% company share`, left ? `${left} month${left == 1 ? "" : "s"} left` : "Completed", `${Math.min(done, need)} of ${need} months, ${left ? "reached in" : "since"} ${on}`, done, need);
    }).join("")}</div>`;
  }
  /* company share timeline (50% after 3 years, 100% after 5 years) */
  function vesting() {
    if (isLocked()) return `<div class="vest"><div class="vest-h"><p class="vt">Company share timeline</p><span class="pill">\u2022\u2022% vested</span></div>
      <div class="track"><i class="fill" style="width:0%"></i><b class="mk on" style="left:0"></b><b class="mk" style="left:60%"></b><b class="mk" style="left:100%"></b><b class="thumb" style="left:0%"></b></div>
      <div class="marks"><span style="left:0">PF start</span><span style="left:60%">3 years \u00b7 50%</span><span style="left:100%">5 years \u00b7 100%</span></div>
      <p class="vnote">\u2022\u2022 years and \u2022\u2022 months completed. If you resign today, you are entitled to <b>\u2022\u2022%</b> of the company share.</p></div>`;
    const j = pfStartDate();
    if (!j) return `<div class="vest"><div class="vest-h"><p class="vt">Company share timeline</p></div><p class="vnote">Record your first salary to see your 3-year and 5-year company share milestones, counted from your PF start month.</p></div>`;
    const now = new Date(), done = Math.max(0, (now.getFullYear() - j.getFullYear()) * 12 + now.getMonth() - j.getMonth());
    const yrs = done / 12, p = Math.min(1, yrs / 5), sh = yrs >= 5 ? 100 : yrs >= 3 ? 50 : 0;
    const y = Math.floor(yrs), m = done % 12;
    const pl = (n, w) => n + " " + w + (n == 1 ? "" : "s");
    return `<div class="vest"><div class="vest-h"><p class="vt">Company share timeline</p><span class="pill">${sh}% vested</span></div>
      <div class="track"><i class="fill" style="width:${p * 100}%"></i><b class="mk on" style="left:0"></b><b class="mk${yrs >= 3 ? " on" : ""}" style="left:60%"></b><b class="mk${yrs >= 5 ? " on" : ""}" style="left:100%"></b><b class="thumb" style="left:${p * 100}%"></b></div>
      <div class="marks"><span style="left:0">PF start</span><span style="left:60%">3 years · 50%</span><span style="left:100%">5 years · 100%</span></div>
      <p class="vnote">${pl(y, "year")} and ${pl(m, "month")} completed since your PF start month (${mName(S.INC[0].from)}). If you resign today, you are entitled to <b>${sh}%</b> of the company share.</p>${countdown(j, done)}</div>`;
  }
  function heroHTML() {
    const l = last(), tot = l.ct || 0, pe = tot ? l.ce / tot * 100 : 0;
    return `<section class="hero glass" aria-labelledby="hk"><div class="hero-top"><div><p class="k" id="hk">Total PF balance</p><p class="big"><span class="cur">৳</span><span data-count="${tot}">${fmt(tot)}</span></p></div>
      <span class="chip">${isLocked() ? "\u2022\u2022" : S.REC.length} ${isLocked() || S.REC.length != 1 ? "months" : "month"} recorded</span></div>
      <div class="split" role="img" aria-label="Your share ${fmt(l.ce)} taka, company share ${fmt(l.cc)} taka"><i class="e" style="width:${pe}%"></i><i class="c" style="width:${tot ? 100 - pe : 0}%"></i></div>
      <dl class="shares"><div class="tile"><dt class="e">Your share</dt><dd>৳ ${fmt(l.ce)}</dd></div><div class="tile"><dt class="c">Company share</dt><dd>৳ ${fmt(l.cc)}</dd></div><div class="tile"><dt>Combined</dt><dd>৳ ${fmt(tot)}</dd></div></dl>
      ${vesting()}</section>`;
  }

  /* ---------- data sync (the app shell decides what to show) ---------- */
  async function hydrate() {                             // true: unlocked and ready, "locked": ciphertext only, false: nothing cached
    try {
      const raw = JSON.parse(LS.get("spf.cache"));
      if (!raw) return false;
      if (Vault.hasPlain(raw)) { LS.del("spf.cache"); return false }   // leftover plain cache from an older version
      if (!(await Vault.restore())) return "locked";
      MEM = await Vault.decTabs(raw); ingest(MEM); return true;
    } catch (e) { MEM = null; return false }
  }
  // Renders nothing itself. Returns { changed, offline, skipped }; throws only when there is no cached data and the server is unreachable.
  async function sync(force) {
    const cached = readCache(); let had = false;
    if (cached) { try { ingest(cached); had = true } catch (e) {} }
    const pend = readQ().length > 0;
    if (had && !pend && !force && cacheAge() < 20000) return { changed: false, skipped: true };      // cache is fresh
    if (!had) UI.show("Loading your passbook", 0);
    try {
      if (pend) await flush();
      if (readQ().length) { UI.hide(); return { changed: false, offline: true } }                       // still offline
      const before = had ? JSON.stringify(cached) : "";
      const fresh = await pull();
      if (!fresh) { ingestDummy(); UI.hide(); return { changed: false, locked: true } }
      const changed = JSON.stringify(fresh) !== before;
      if (changed || !had) ingest(fresh);
      UI.hide(); return { changed: changed || !had };
    } catch (e) {
      UI.hide();
      if (e.auth) { Auth.toLogin(); return { changed: false } }
      if (had) return { changed: false, offline: true };
      throw e;
    }
  }

  window.$ = $; window.fmt = fmt;
  window.Core = { plans, plan, coPct, designation, CONFIG: C, PAGE, S, ICON, esc, heroHTML, vesting, msCard, pfStartDate, api, pull, login, unlock, changeKey, lock, lockInfo, isLocked, ingestDummy, ingest, hydrate, sync, saveCache, cacheAge, cachedAt: () => +LS.get("spf.cacheAt") || 0, split, structFor, pct, last, pending, nextMonth, nextM, ym, iso, mName, payDate, num,
    logout, flush, titleCase, undoLeft, canUndo, reset: () => { MEM = null; Vault.forget(); ingest({}) } };
})();
