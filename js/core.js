/* Shared logic: storage, API, PF calculation, navigation. Loaded on every page. */
(function () {
  const C = window.CONFIG;
  const $ = id => document.getElementById(id);
  const fmt = n => Math.round(n).toLocaleString("en-IN");
  const num = v => parseFloat(String(v || "0").replace(/,/g, "")) || 0;
  const root = document.body.dataset.root || "";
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
  const mName = s => { const [y, m] = s.split("-"); return new Date(y, m - 1, 1).toLocaleString("en-GB", { month: "short", year: "numeric" }) };
  const nextM = s => { let [y, m] = s.split("-").map(Number); m++; if (m > 12) { m = 1; y++ } return y + "-" + pad(m) };
  const payDate = s => { const [y, m] = nextM(s).split("-").map(Number); return new Date(y, m - 1, C.PAYDAY) };
  // Splits gross into components. If a custom basic is given, the rest is shared
  // between house rent, medical, conveyance and others in the same ratio as CONFIG.SPLIT.
  function split(g, basic) {
    if (basic > 0 && basic < g) {
      const rest = g - basic, t = 1 - C.SPLIT[0];
      const h = Math.round(rest * C.SPLIT[1] / t), m = Math.round(rest * C.SPLIT[2] / t), v = Math.round(rest * C.SPLIT[3] / t);
      return { gross: g, basic, hr: h, med: m, conv: v, oth: g - basic - h - m - v };
    }
    const a = C.SPLIT.map(p => Math.round(g * p));
    return { gross: g, basic: a[0], hr: a[1], med: a[2], conv: a[3], oth: g - a[0] - a[1] - a[2] - a[3] };
  }

  /* ---------- session / storage ---------- */
  const saveCache = d => { LS.set("spf.cache", JSON.stringify(d)); LS.set("spf.cacheAt", String(Date.now())) };
  const readCache = () => { try { return JSON.parse(LS.get("spf.cache")) } catch (e) { return null } };
  const cacheAge = () => Date.now() - (+LS.get("spf.cacheAt") || 0);
  const ERR = { BAD_PASSWORD: "Incorrect password. Please try again.", WEAK: "The new password must be at least 6 characters.", BAD_REQUEST: "The request was invalid. Reload the page and try again.", AUTH: "Your session has expired. Please log in again." };
  function logout() {
    const t = Auth.token();
    try { if (t && C.URL) fetch(C.URL, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ token: t, a: "logout" }), keepalive: true }).catch(() => {}) } catch (e) {}
    Auth.clear(); LS.del("spf.q"); location.href = root + "pages/login.html";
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
  async function login(pw) {
    checkUrl();
    const j = await post({ a: "login", password: pw });
    Auth.start(j.token); delete j.token; LS.del("spf.q"); saveCache(j); return j;
  }
  async function pull() {
    checkUrl();
    const j = await call(C.URL + "?token=" + encodeURIComponent(Auth.token()));
    saveCache(j); return j;
  }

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
    if (a == "rec") D.Records.push(data);
    if (a == "undo" && D.Records.length > 1) D.Records.pop();
    return D;
  }
  async function api(a, data) {
    checkUrl();
    if (a == "passwd") {                       // password changes must be verified by the server
      UI.show("Updating password");
      try { await post({ token: Auth.token(), a, data }); return true } finally { UI.hide() }
    }
    let D = readCache();
    if (!D) D = await pull();
    D = applyOp(D, a, data); saveCache(D);
    writeQ(readQ().concat([{ id: uid(), a, data }]));
    flush();
    return D;
  }

  /* ---------- state ---------- */
  function ingest(d) {
    S.P = {}; (d.Profile || []).slice(1).forEach(r => S.P[r[0]] = r[1]);
    S.INC = (d.Increments || []).slice(1).filter(r => r[0]).map(r => ({ from: r[0], gross: num(r[1]), basic: num(r[2]), hr: num(r[3]), med: num(r[4]), conv: num(r[5]), oth: num(r[6]), amt: num(r[7]), note: r[8] || "" })).sort((a, b) => a.from.localeCompare(b.from));
    S.REC = (d.Records || []).slice(1).filter(r => r[0]).map(r => ({ m: r[0], date: r[1], gross: num(r[2]), basic: num(r[3]), hr: num(r[4]), med: num(r[5]), conv: num(r[6]), oth: num(r[7]), emp: num(r[8]), co: num(r[9]), net: num(r[10]), ce: num(r[11]), cc: num(r[12]), ct: num(r[13]) }));
  }
  const structFor = m => { let c = null; S.INC.forEach(r => { if (r.from <= m) c = r }); if (!c) return null;
    // use the saved breakdown (custom basic); fall back to the default split for rows without one
    return c.basic > 0 && (c.hr || c.med || c.conv || c.oth) ? { gross: c.gross, basic: c.basic, hr: c.hr, med: c.med, conv: c.conv, oth: c.oth } : split(c.gross);
  };
  const pct = () => +(S.P.pf || 7) / 100;
  const last = () => S.REC[S.REC.length - 1] || { ce: 0, cc: 0, ct: 0 };
  function pending() {
    if (!S.INC.length) return [];
    const cm = ym(new Date()), done = new Set(S.REC.map(r => r.m)), out = [];
    let s = S.INC[0].from;
    while (s < cm) { if (!done.has(s)) out.push(s); s = nextM(s) }
    return out;
  }
  const nextMonth = () => S.REC.length ? nextM(S.REC[S.REC.length - 1].m) : (S.INC[0] ? S.INC[0].from : C.START_MONTH);

  /* ---------- UI ---------- */
  const esc = t => String(t == null ? "" : t).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const titleCase = t => String(t || "").toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
  const ICON = {
    home: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    increment: '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>',
    records: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    pf: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',
    settings: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>'
  };
  const NAV = [["home", "index.html", "Home"], ["increment", "pages/increment.html", "Increment"], ["records", "pages/records.html", "Records"], ["pf", "pages/pf.html", "PF"], ["settings", "pages/settings.html", "Settings"]];
  function buildNav(page) {
    const n = $("nav"); if (!n) return;
    n.innerHTML = NAV.map(([k, h, t]) => `<a href="${root + h}"${k == page ? ' class="cur" aria-current="page"' : ""}><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg><span>${t}</span></a>`).join("");
  }
  function setStatus(t, bad) { const e = $("status"); if (e) { e.textContent = t; e.className = "msg" + (bad || !t ? "" : " ok") } }
  function header() {
    const P = S.P, t = $("title"), w = $("who");
    if (t && P.company) t.textContent = P.company;
    if (w && P.name) w.innerHTML = `<b>${esc(titleCase(P.name))}</b><span>${esc(P.designation || "")}</span><span>${esc(P.empid || "")}</span>`;
  }

  /* company share timeline (50% after 3 years, 100% after 5 years) */
  function vesting() {
    const j = S.P.join;
    if (!j) return `<div class="vest"><p class="vt">Company share timeline</p><p class="vnote">Add your joining date to see your 3-year and 5-year company share milestones. <a href="${root}pages/settings.html">Add joining date</a></p></div>`;
    const yrs = (new Date() - new Date(j)) / (365.25 * 864e5), p = Math.max(0, Math.min(1, yrs / 5)), sh = yrs >= 5 ? 100 : yrs >= 3 ? 50 : 0;
    const y = Math.max(0, Math.floor(yrs)), m = Math.max(0, Math.floor((yrs - y) * 12));
    const pl = (n, w) => n + " " + w + (n == 1 ? "" : "s");
    return `<div class="vest"><p class="vt">Company share timeline</p>
      <div class="track"><span class="fill" style="width:${p * 100}%"></span>
       <span class="mk start" style="left:0"><em>Joining<br>&nbsp;</em></span><span class="mk" style="left:60%"><em>3 years<br>50%</em></span><span class="mk end" style="left:100%"><em>5 years<br>100%</em></span>
       <span class="thumb" style="left:${p * 100}%"></span></div>
      <p class="vnote">${pl(y, "year")} and ${pl(m, "month")} completed. If you resign today, you are entitled to <b>${sh}%</b> of the company share.</p></div>`;
  }
  function heroHTML() {
    const l = last(), tot = l.ct || 0, pe = tot ? l.ce / tot * 100 : 0;
    return `<section class="hero" aria-labelledby="hk"><div><p class="k" id="hk">Total PF balance</p><p class="big"><span class="cur">৳</span>${fmt(tot)}</p></div>
      <div><div class="split" role="img" aria-label="Your share ${fmt(l.ce)} taka, company share ${fmt(l.cc)} taka"><i class="e" style="width:${pe}%"></i><i class="c" style="width:${tot ? 100 - pe : 0}%"></i></div>
      <dl class="shares"><div><dt class="e">Your share</dt><dd>৳ ${fmt(l.ce)}</dd></div><div><dt class="c">Company share</dt><dd>৳ ${fmt(l.cc)}</dd></div><div><dt>Months recorded</dt><dd>${S.REC.length}</dd></div></dl></div>
      ${vesting()}</section>`;
  }

  /* boot: render instantly from cache, then sync with the Sheet in the background */
  async function boot(o) {
    if (!Auth.valid()) { Auth.toLogin(); return }
    if (o.nav !== false) buildNav(o.page);
    const lk = $("lock"); if (lk) { lk.hidden = false; lk.onclick = logout }
    const go = () => { header(); if (S.P.name) o.onData(S) };
    const cached = readCache();
    if (cached) {
      try { ingest(cached) } catch (e) {}
      if (o.setup) { if (S.P.name) { location.replace(root + "index.html"); return } o.onData(S) }
      else if (S.P.name) go();
    } else UI.show("Loading your passbook", 0);
    const pend = readQ().length > 0;
    if (cached && !pend && cacheAge() < 20000) { if (!S.P.name && !o.setup) { location.replace(root + "pages/setup.html") } return }   // cache is fresh: no network call needed
    try {
      if (pend) await flush();
      if (readQ().length) { UI.hide(); return }              // offline: keep showing the cache
      const before = cached ? JSON.stringify(cached) : "";
      const fresh = await pull();
      const changed = JSON.stringify(fresh) !== before;
      if (changed || !cached) ingest(fresh);
      UI.hide();
      if (o.setup) { if (S.P.name) { location.replace(root + "index.html"); return } if (changed || !cached) o.onData(S); return }
      if (!S.P.name) { location.replace(root + "pages/setup.html"); return }
      const t = new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
      const st = $("status"); if (st) { st.textContent = "Synced at " + t + ". Click to refresh."; st.className = "msg sync"; st.style.cursor = "pointer"; st.onclick = () => { LS.del("spf.cacheAt"); location.reload() } }
      if (changed || !cached) go();
    } catch (e) {
      UI.hide();
      if (e.auth) { Auth.toLogin(); return }
      setStatus(cached ? "Offline. Showing the last saved data." : e.message, !cached);
    }
  }

  window.$ = $; window.fmt = fmt;
  window.Core = { CONFIG: C, PAGE, S, esc, heroHTML, vesting, boot, api, pull, login, ingest, saveCache, split, structFor, pct, last, pending, nextMonth, nextM, ym, iso, mName, payDate, num,
    logout, flush, titleCase, setStatus, header };
})();
