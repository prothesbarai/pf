/* App shell: one URL for the whole app. Views are swapped in place and the address bar never changes. */
(function () {
  const { S, esc, ICON } = Core;
  const view = $("view");
  const PROTECTED = ["home", "increment", "records", "pf", "settings"];
  const NAV = [["home", "Home"], ["increment", "Increment"], ["records", "Records"], ["pf", "PF"], ["settings", "Settings"]];
  const ic = k => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;
  const SIZE = Core.PAGE;
  let cur = null, ready = false, syncing = false, status = null, shownTotal = 0;
  const V = {};

  /* ---------- shared pieces ---------- */
  const head = title => `<div class="page-head"><div><h1 id="h1">${title}</h1><div class="who" id="who"></div></div><button class="sync" id="status" type="button" hidden></button></div>`;
  // A small, self-contained SVG trend line with a soft gradient fill underneath — no chart library needed.
  let trendUid = 0;
  function trendChart(points, { fmtY = fmt, locked = false, color = "--jade", label = "trend" } = {}) {
    if (points.length < 2) return "";
    const W = 640, H = 200, pad = 18, ys = points.map(p => p.y), mn = Math.min(...ys, 0), mx = Math.max(...ys, 1);
    const x = i => pad + i * (W - pad * 2) / (points.length - 1);
    const y = v => H - pad - (v - mn) / (mx - mn || 1) * (H - pad * 2);
    const pts = points.map((p, i) => [x(i), y(p.y)]);
    const line = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
    const area = line + ` L${pts[pts.length - 1][0].toFixed(1)} ${H - pad} L${pts[0][0].toFixed(1)} ${H - pad} Z`;
    const gid = "tcg" + (trendUid++);
    const dots = pts.map((p, i) => `<circle class="tc-dot" style="stroke:var(${color})" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${i === pts.length - 1 ? 5.5 : 3.5}"><title>${esc(points[i].label)}: ${locked ? "\u2022\u2022\u2022\u2022\u2022\u2022" : fmtY(points[i].y)}</title></circle>`).join("");
    const last = points[points.length - 1];
    return `<svg class="trend" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(label)}">
      <defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(${color})" stop-opacity=".38"/><stop offset="100%" stop-color="var(${color})" stop-opacity="0"/></linearGradient></defs>
      <path class="tc-area" d="${area}" fill="url(#${gid})" stroke="none"/>
      <path class="tc-line" style="stroke:var(${color})" d="${line}" fill="none"/>
      ${dots}
    </svg><div class="trend-ends"><span>${esc(points[0].label)}</span><b>${locked ? "\u2022\u2022\u2022\u2022\u2022\u2022" : fmtY(last.y)}</b><span>${esc(last.label)}</span></div>`;
  }
  function fillWho() {
    const P = S.P, w = $("who"), t = $("title");
    if (t && P.company) t.textContent = P.company;
    if (w && P.name) w.innerHTML = `<b>${esc(Core.titleCase(P.name))}</b><span>${esc(P.designation || "")}</span><span>${esc(P.empid || "")}</span>`;
  }
  function setStatus(kind, text) {
    status = text ? { kind, text } : null; paintStatus();
  }
  function paintStatus() {
    const e = $("status"); if (!e) return;
    if (!status) { e.hidden = true; return }
    e.hidden = false; e.className = "sync " + status.kind; e.innerHTML = `<i></i><span>${esc(status.text)}</span>`;
    e.title = "Click to refresh"; e.onclick = () => sync(true);
  }
  function animateCounts(fromZero) {
    document.querySelectorAll("[data-count]").forEach(el => {
      const to = +el.dataset.count, from = fromZero ? 0 : shownTotal;
      if (to === from || matchMedia("(prefers-reduced-motion:reduce)").matches) { shownTotal = to; el.textContent = fmt(to); return }
      const t0 = performance.now(), D = 900;
      (function step(t) {
        const p = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - p, 4);
        el.textContent = fmt(from + (to - from) * e);
        if (p < 1) requestAnimationFrame(step); else shownTotal = to;
      })(t0);
    });
  }
  const msg = (id, text, ok) => { const e = $(id); if (e) { e.className = "msg" + (ok ? " ok" : ""); e.textContent = text } };
  const emptyBox = (icon, text) => `<div class="empty"><div class="ring">${ic(icon)}</div>${text}</div>`;
  const loadMore = (shown, total, id) => `<div class="pager"><span>Showing ${Math.min(shown, total)} of ${total}</span>${shown < total ? `<button class="btn ghost" id="${id}" type="button">Load more</button>` : ""}</div>`;

  /* ---------- global decrypt / lock ---------- */
  function paintDec() {
    const b = $("decbtn"); if (!b) return;
    const lk = Core.isLocked();
    b.classList.toggle("on", lk);
    b.setAttribute("aria-label", lk ? "Decrypt data" : "Lock data");
    b.querySelector("span").textContent = lk ? "Decrypt" : "Lock";
  }
  function lockNow() { Core.lock(); go(cur || "home", { replace: true, force: true }) }
  function closeUnlock() { const m = $("mdl"); if (m) m.remove(); document.removeEventListener("keydown", escClose) }
  function escClose(e) { if (e.key === "Escape") closeUnlock() }
  function openUnlock() {
    if ($("mdl") || !Core.isLocked()) return;
    const create = Core.lockInfo().create, m = document.createElement("div");
    m.id = "mdl"; m.className = "mdl"; m.setAttribute("role", "dialog"); m.setAttribute("aria-modal", "true"); m.setAttribute("aria-labelledby", "mt");
    m.innerHTML = `<form class="mdl-card glass lockcard" id="uf" autocomplete="off" novalidate><div class="lock-ic" aria-hidden="true">${ic("lock")}</div>
      <h2 id="mt">${create ? "Create your secret key" : "Decrypt all data"}</h2>
      <p class="muted" style="margin:0 0 16px">${create ? "Choose a secret key. Everything is encrypted with it before it reaches your Google Sheet. It is never stored anywhere, so remember it." : "Enter your secret key. Every value in every tab is decrypted and stays readable until you lock again or close the browser."}</p>
      <div class="field"><label for="uk">${create ? "New secret key" : "Your secret key"}</label><div class="pwrap"><input id="uk" type="password" autocomplete="off" autocapitalize="off" spellcheck="false"><button type="button" class="eye" id="ueye" aria-label="Show key" aria-pressed="false">${ic("eye")}</button></div></div>
      ${create ? `<div class="field"><label for="uk2">Confirm secret key</label><input id="uk2" type="password" autocomplete="off" autocapitalize="off" spellcheck="false"></div><p class="hint">At least 6 characters. A long phrase is much safer than a short word.</p>`
        : `<details class="sw"><summary>Switching to a new key?</summary><div class="field"><label for="up">Previous key</label><input id="up" type="password" autocomplete="off" autocapitalize="off" spellcheck="false"></div><p class="hint">Type your new key above and the key your data is locked with right now here. It is re-locked with the new key automatically.</p></details>`}
      <button class="btn gold lg block" id="dec" type="submit" style="margin-top:20px">${create ? "Encrypt &amp; continue" : "Decrypt all data"}</button>
      <div class="msg" id="umsg" role="alert" aria-live="polite"></div><div class="btns" style="margin-top:14px"><button class="btn ghost" id="mx" type="button">Cancel</button></div></form>`;
    document.body.appendChild(m);
    m.addEventListener("mousedown", e => { if (e.target === m) closeUnlock() });
    document.addEventListener("keydown", escClose);
    $("mx").onclick = closeUnlock;
    $("ueye").onclick = () => { const h = $("uk").type === "password"; $("uk").type = h ? "text" : "password"; $("ueye").setAttribute("aria-pressed", h); $("ueye").setAttribute("aria-label", h ? "Hide key" : "Show key"); $("uk").focus() };
    $("uf").addEventListener("submit", async e => {
      e.preventDefault();
      const k = $("uk").value.trim();
      if (!k) return msg("umsg", "Enter your secret key.");
      if (create && k !== $("uk2").value.trim()) return msg("umsg", "The two keys do not match.");
      msg("umsg", ""); $("dec").disabled = true; UI.show(create ? "Encrypting" : "Decrypting", 80);
      try {
        const d = await Core.unlock(k, create || !$("up") ? "" : $("up").value);
        Core.ingest(d); UI.hide(); closeUnlock();
        setStatus("", syncedText());
        go(cur || "home", { replace: true, force: true });
      } catch (err) {
        UI.hide();
        if (err.auth) { closeUnlock(); Auth.toLogin(); return }
        msg("umsg", err.message); $("dec").disabled = false; $("uk").select();
      }
    });
    setTimeout(() => { const k = $("uk"); if (k) k.focus() }, 30);
  }
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-dec]"); if (!b) return;
    e.preventDefault(); Core.isLocked() ? openUnlock() : lockNow();
  });

  /* ---------- router ---------- */
  function guard(name) {
    if (!Auth.valid()) return "login";
    if (name === "login") return ready && !S.P.name ? "setup" : "home";
    if (ready && !S.P.name) return "setup";
    if (name === "setup" && ready) return "home";
    return V[name] ? name : "home";
  }
  function buildNav(name) {
    const html = NAV.map(([k, t]) => `<button class="nb" type="button" data-go="${k}"${k === name ? ' aria-current="page"' : ""}>${ic(k)}<span>${t}</span></button>`).join("");
    $("nav").innerHTML = html; $("tabbar").innerHTML = html;
  }
  function go(name, o = {}) {
    name = guard(name);
    if (name === cur && !o.force) return;
    if (name === "login") { Core.reset(); ready = false; status = null }
    if (!o.pop) { try { const st = { v: name }; (o.replace || !history.state) ? history.replaceState(st, "") : history.pushState(st, "") } catch (e) {} }
    cur = name; const v = V[name];
    document.body.dataset.view = name;
    const showNav = PROTECTED.includes(name);
    $("top").hidden = !showNav; $("tabbar").hidden = !showNav;
    if (showNav) buildNav(name);
    view.innerHTML = v.tpl();
    if (showNav && Core.isLocked()) view.insertAdjacentHTML("afterbegin", `<div class="lockbar glass" role="status"><span class="lk">${ic("lock")}</span><div><b>Your data is encrypted</b><span>All values are hidden. Decrypt to see everything.</span></div><button class="btn gold" data-dec type="button">Decrypt all data</button></div>`);
    paintDec();
    if (v.init) v.init();
    fillWho(); paintStatus();
    if (ready && v.render) v.render();
    document.title = (v.title ? v.title + " · " : "") + (S.P.company || "Salary & PF");
    window.scrollTo(0, 0); view.focus({ preventScroll: true });
    animateCounts(true);
  }
  function refresh() { if (cur && V[cur].render && ready) { V[cur].render(); fillWho(); animateCounts(false) } }
  window.App = { go, refresh };

  document.addEventListener("click", e => {
    const b = e.target.closest("[data-go]"); if (!b) return;
    e.preventDefault(); go(b.dataset.go);
  });
  $("lock").onclick = () => Core.logout();
  // one tab decrypts or locks -> every tab of this browser follows
  window.addEventListener("storage", async e => {
    if (e.key !== "spf.key" || !Auth.valid() || !ready) return;
    if (e.newValue) { if (Core.isLocked() && await Vault.restore()) { closeUnlock(); await sync(true); if (!Core.isLocked()) go(cur || "home", { replace: true, force: true }) } }
    else if (!Core.isLocked()) { closeUnlock(); lockNow() }
  });
  window.addEventListener("popstate", e => go((e.state && e.state.v) || "home", { pop: true, force: true }));

  /* ---------- sync with the Sheet ---------- */
  function syncedText() { const t = Core.cachedAt(); return "Synced " + (t ? new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "just now") }
  async function sync(force) {
    if (syncing || !Auth.valid() || (ready && Core.isLocked())) return;
    syncing = true; if (ready) setStatus("busy", "Syncing...");
    try {
      const r = await Core.sync(force);
      if (!Auth.valid()) return;
      const first = !ready; ready = true;
      if (r.locked) { setStatus("", ""); if (first) { go(history.state && history.state.v || "home", { replace: true, force: true }); if (Core.lockInfo().create) openUnlock() } return }
      if (r.offline) setStatus("off", "Offline. Showing saved data"); else setStatus("", syncedText());
      if (first) go(history.state && history.state.v || "home", { replace: true, force: true });
      else if (r.changed) {
        if (!S.P.name && cur !== "setup") go("setup", { replace: true, force: true });
        else if (S.P.name && cur === "setup") go("home", { replace: true, force: true });
        else refresh();
      }
    } catch (e) {
      if (!ready) fatal(e.message); else setStatus("err", "Sync failed. Click to retry");
    } finally { syncing = false }
  }
  function fatal(text) {
    view.innerHTML = `<div class="onb"><div class="card glass pad empty">${emptyBox("clock", "<h2 style='margin:0 0 6px;color:var(--text)'>Could not load your data</h2><p style='margin:0 0 20px'>" + esc(text) + "</p>")}<button class="btn" id="retry" type="button">Try again</button></div></div>`;
    $("retry").onclick = () => sync(true);
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    if (!Auth.valid() && cur !== "login") { Auth.clear(); go("login", { replace: true, force: true }); return }
    if (ready && Date.now() - Core.cachedAt() > 60000) sync();
  });

  /* ================= LOGIN ================= */
  V.login = {
    title: "Login",
    tpl: () => `<div class="auth"><aside class="auth-side"><div class="auth-brand"><img src="assets/favicon.svg" alt="" width="38" height="38"><span>Salary &amp; PF</span></div><div class="orb" aria-hidden="true"></div>
      <div><h2>Your salary and PF, <em>beautifully</em> in one place.</h2><p>Track monthly salary, Provident Fund and increments in a private dashboard that lives in your own Google Sheet.</p>
      <ul><li>${ic("check")}Record salary the day it arrives</li><li>${ic("check")}PF calculated automatically from Basic</li><li>${ic("check")}Increments update everything instantly</li></ul></div>
      <span class="auth-foot">Your data stays in your own Google Sheet.</span></aside>
      <section class="auth-main"><form class="auth-card glass" id="f" autocomplete="on" novalidate><h1>Welcome back</h1><p class="lead">Enter your password to continue.</p>
      <input type="text" name="username" value="salary-pf" autocomplete="username" hidden>
      <div class="field"><label for="pw">Password</label><div class="pwrap"><input id="pw" name="password" type="password" autocomplete="current-password" autofocus required aria-describedby="msg">
      <button type="button" class="eye" id="eye" aria-label="Show password" aria-pressed="false">${ic("eye")}</button></div><div class="caps" id="caps" hidden>Caps Lock is on.</div></div>
      <button class="btn lg block" id="go" type="submit" style="margin-top:22px"><span id="gol">Login</span></button><div class="msg" id="msg" role="alert" aria-live="polite"></div></form></section></div>`,
    init() {
      const busy = b => { $("go").disabled = b; $("gol").textContent = b ? "Checking..." : "Login"; $("pw").readOnly = b; b ? UI.show("Verifying", 80) : UI.hide() };
      $("f").addEventListener("submit", async e => {
        e.preventDefault();
        const p = $("pw").value;
        if (!p.trim()) { msg("msg", "Enter your password."); $("pw").focus(); return }
        busy(true); msg("msg", "");
        try {
          await Core.login(p);
          Core.ingestDummy(); ready = true; busy(false);
          go("home", { replace: true, force: true });            // every login starts encrypted: the UI shows, the values are masked
          if (Core.lockInfo().create) openUnlock();
        } catch (err) {
          busy(false);
          msg("msg", err.code === "BAD_PASSWORD" && err.left > 0 && err.left < 3 ? err.message + " " + err.left + " attempt" + (err.left == 1 ? "" : "s") + " left." : err.message);
          $("pw").select();
        }
      });
      $("eye").onclick = () => { const h = $("pw").type === "password"; $("pw").type = h ? "text" : "password"; $("eye").setAttribute("aria-pressed", h); $("eye").setAttribute("aria-label", h ? "Hide password" : "Show password"); $("pw").focus() };
      $("pw").addEventListener("keyup", e => { $("caps").hidden = !(e.getModifierState && e.getModifierState("CapsLock")) });
    }
  };

  /* ================= SETUP ================= */
  const profileForm = (extra) => `<div class="row">
    <div class="field"><label for="pn">Name</label><input id="pn" autocomplete="name"></div>
    <div class="field"><label for="pe">Employee ID</label><input id="pe"></div>
    <div class="field"><label for="pd">Designation</label><input id="pd"></div>
    <div class="field"><label for="pc">Company</label><input id="pc"></div>
    <div class="field"><label for="pt">PF plan</label><select id="pt"><option value="7">Head Office 7% + 7%</option><option value="10">Others 10% + 10%</option></select></div>
    <div class="field"><label for="pj">Joining date</label><input id="pj" type="date"></div>${extra || ""}</div>
    <p class="hint" style="margin-top:14px">Joining date is for your own record only. Your 3-year / 5-year company-share milestones always count from your <b>PF start month</b> — the month of your very first recorded salary — never from this date.</p>
    <h3 class="sec-t" style="margin:26px 0 8px;font-size:16px">Salary structure</h3>
    <p class="hint" style="margin:0 0 14px">Saved here, encrypted, in your Sheet — not just on this phone.</p>
    <div class="row">
      <div class="field"><label for="ppd">Usual payday (day of month)</label><input id="ppd" type="number" inputmode="numeric" min="1" max="28"></div>
      <div class="field"><label for="psb">Basic %</label><input id="psb" type="number" inputmode="numeric" min="0" max="100"></div>
      <div class="field"><label for="psh">House rent %</label><input id="psh" type="number" inputmode="numeric" min="0" max="100"></div>
      <div class="field"><label for="psm">Medical %</label><input id="psm" type="number" inputmode="numeric" min="0" max="100"></div>
      <div class="field"><label for="psc">Conveyance %</label><input id="psc" type="number" inputmode="numeric" min="0" max="100"></div>
    </div>`;
  const readProfile = () => ({ name: $("pn").value, empid: $("pe").value, designation: $("pd").value, company: $("pc").value, pf: $("pt").value, join: $("pj").value,
    payday: $("ppd").value, split: [$("psb").value, $("psh").value, $("psm").value, $("psc").value].map(v => +v || 0).join(",") });
  const fillSplit = (payday, splitStr) => {
    $("ppd").value = payday;
    const s = String(splitStr || "").split(",").map(Number);
    const a = (s.length === 4 && s.every(x => x >= 0)) ? s.map(Math.round) : Core.CONFIG.SPLIT.map(x => Math.round(x * 100));
    $("psb").value = a[0]; $("psh").value = a[1]; $("psm").value = a[2]; $("psc").value = a[3];
  };
  V.setup = {
    title: "Set up",
    tpl: () => `<div class="onb"><div class="onb-h"><span class="pill">Welcome</span><h1>Set up your profile</h1><p class="muted" style="margin:0">You only need to enter this once. You can change it later in Settings.</p></div>
      <div class="card glass pad">${profileForm(`<div class="field"><label for="pm">PF start month <span class="muted" style="font-weight:400">(not your joining date — the month your PF deductions began)</span></label><input id="pm" type="month"></div><div class="field"><label for="pg">Gross salary (৳)</label><input id="pg" type="number" inputmode="numeric"></div>`)}
      <div class="btns"><button class="btn lg" id="init" type="button">Save &amp; get started</button></div><div class="msg" id="pmsg"></div></div></div>`,
    render() { $("pn").value = ""; $("pe").value = ""; $("pd").value = ""; $("pc").value = ""; $("pt").value = "7"; $("pm").value = ""; $("pg").value = ""; fillSplit(Core.CONFIG.PAYDAY, "") },
    init() {
      $("init").onclick = async () => {
        msg("pmsg", ""); $("init").disabled = true;
        try {
          await Core.api("profile", readProfile());
          Object.assign(Core.S.P, readProfile());   // so the split/payday just saved are used for this very first record
          const b = Core.split(+$("pg").value);
          Core.ingest(await Core.api("inc", [$("pm").value, b.gross, b.basic, b.hr, b.med, b.conv, b.oth, 0, "Initial"]));
          go("home", { replace: true, force: true });
        } catch (e) { msg("pmsg", e.message); $("init").disabled = false }
      };
    }
  };

  /* ================= HOME ================= */
  const COLORS = ["--c1", "--c2", "--c3", "--c4", "--c5"];
  // Quick dashboard numbers under the hero: avg monthly PF, months recorded, and the next milestone
  // counted correctly from the PF start month (never the employee joining date).
  function statStrip() {
    const lock = Core.isLocked(), R = S.REC, n = R.length;
    const avg = n ? R.reduce((s, r) => s + r.emp + r.co, 0) / n : 0;
    const j = Core.pfStartDate(), yrs = j ? (new Date() - j) / (365.25 * 864e5) : -1;
    let ms;
    if (!j) ms = "—";
    else if (yrs < 3) ms = Math.max(0, Math.ceil((3 - yrs) * 12)) + " mo to 3yr · 50%";
    else if (yrs < 5) ms = Math.max(0, Math.ceil((5 - yrs) * 12)) + " mo to 5yr · 100%";
    else ms = "Fully vested";
    const cells = [
      ["Months recorded", lock ? "••" : n],
      ["Avg monthly PF", lock ? "••••••" : "৳ " + fmt(avg)],
      ["PF start", lock || !j ? "••••••" : Core.mName(S.INC[0].from)],
      ["Next milestone", lock ? "••••••" : ms]
    ];
    return `<div class="stat-strip">${cells.map(([k, v]) => `<div class="stat-cell"><b>${esc(String(v))}</b><span>${k}</span></div>`).join("")}</div>`;
  }
  V.home = {
    title: "Home",
    tpl: () => head("Salary &amp; PF") + `<div id="hero"></div><section class="sec"><div id="stats"></div></section><section class="sec"><h2 class="sec-t">Monthly salary</h2><div id="pay"></div></section><section class="sec"><h2 class="sec-t">Current salary structure</h2><div id="cur"></div></section>`,
    render() {
      const { INC } = S, now = new Date(), cm = Core.ym(now);
      $("hero").innerHTML = Core.heroHTML();
      { const h = now.getHours(), g = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; $("h1").textContent = g + ", " + Core.titleCase(String(S.P.name).split(" ")[0]) }
      $("stats").innerHTML = statStrip();
      if (!INC.length) { $("pay").innerHTML = `<div class="card glass">${emptyBox("inbox", "No salary structure yet. Open Settings and save your profile.")}</div>`; return }
      const b = Core.structFor(cm) || Core.structFor(INC[0].from), pend = Core.pending(), keep = $("rd") && $("rd").value;
      if (Core.isLocked()) {
        $("pay").innerHTML = `<div class="pay idle glass"><div><span class="ok-tag">${ic("lock")}Encrypted</span><p class="k">Salary status</p><p class="net">\u2022\u2022\u2022\u2022\u2022\u2022</p><p class="muted">Decrypt your data to see what is due and to record your salary.</p></div></div>`;
      } else if (pend.length) {
        const m = pend[0], s = Core.structFor(m), e = Math.round(s.basic * Core.pct()), more = pend.length - 1, min = Core.nextM(m) + "-01", today = Core.iso(now);
        const dv = keep && keep >= min && keep <= today ? keep : today;
        $("pay").innerHTML = `<div class="pay due glass"><div><span class="due-tag"><i></i>Action needed</span><p class="k">Did you receive your ${Core.mName(m)} salary?</p><p class="net"><span class="cur">৳</span>${fmt(s.gross - e)}</p>
          <p class="muted">Gross ${fmt(s.gross)} less employee PF ${fmt(e)}. Pick the day it actually reached you.${more ? ` ${more} more month${more == 1 ? "" : "s"} pending after this one.` : ""}</p></div>
          <div class="pay-r"><label for="rd">Date received</label><input id="rd" type="date" min="${min}" max="${today}" value="${dv}"><button class="btn gold lg" id="recbtn" type="button">Yes, I received it</button></div></div><div class="msg" id="rmsg"></div>`;
        $("recbtn").onclick = () => record(m);
      } else {
        const nx = Core.nextMonth(), op = Core.nextM(nx).split("-").map(Number), od = new Date(op[0], op[1] - 1, 1);
        $("pay").innerHTML = `<div class="pay idle glass"><div><span class="ok-tag">${ic("check")}All caught up</span><p class="k">Next salary</p><p class="net">${Core.mName(nx)}</p><p class="muted">You can record your ${Core.mName(nx)} salary from ${od.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}. The button appears automatically on the 1st of the month, so you can confirm it whenever it arrives.</p></div></div>`;
      }
      const e = Math.round(b.basic * Core.pct()), parts = [["Basic pay", b.basic], ["House rent", b.hr], ["Medical", b.med], ["Conveyance", b.conv], ["Others", b.oth]];
      $("cur").innerHTML = `<div class="stack" role="img" aria-label="Gross salary breakdown">${parts.map((p, i) => `<i style="width:${p[1] / b.gross * 100}%;background:var(${COLORS[i]})"></i>`).join("")}</div>
        <div class="scroll glass"><table><thead><tr><th>Item</th><th>Amount</th></tr></thead><tbody>${parts.map((p, i) => `<tr><td><span class="dot" style="background:var(${COLORS[i]})"></span>${p[0]}</td><td>${fmt(p[1])}</td></tr>`).join("")}
        <tr class="y"><td>Gross salary</td><td>${fmt(b.gross)}</td></tr><tr class="pfr"><td>Employee PF deduction</td><td>− ${fmt(e)}</td></tr><tr class="net"><td>Net pay</td><td>${fmt(b.gross - e)}</td></tr></tbody></table></div>`;
    }
  };
  async function record(m) {
    const d = $("rd").value;
    if (!d) return msg("rmsg", "Choose the date you received it.");
    if (d < $("rd").min || d > $("rd").max) return msg("rmsg", "The date must be between " + new Date($("rd").min).toLocaleDateString("en-GB") + " and today.");
    $("recbtn").disabled = true;
    const s = Core.structFor(m), l = Core.last(), emp = Math.round(s.basic * Core.pct()), co = emp;
    const row = [m, d, s.gross, s.basic, s.hr, s.med, s.conv, s.oth, emp, co, s.gross - emp, l.ce + emp, l.cc + co, l.ce + l.cc + emp + co];
    try { Core.ingest(await Core.api("rec", row)); refresh() } catch (e) { msg("rmsg", e.message); $("recbtn").disabled = false }
  }

  /* ================= INCREMENT ================= */
  let incShown = SIZE;
  V.increment = {
    title: "Increment",
    tpl: () => head("Increment") + `<div class="two"><section class="sec"><h2 class="sec-t">New increment</h2><div class="card glass pad">
      <div class="field"><label for="imode">How do you want to enter it?</label><select id="imode"><option value="add">Increment amount (added to current gross)</option><option value="gross">New gross salary</option></select></div>
      <div class="field"><label for="ia" id="ial">Increment amount (৳)</label><input id="ia" type="number" inputmode="numeric" placeholder="e.g. 5000"></div>
      <div class="field"><label for="ib">New basic salary (৳), optional</label><input id="ib" type="number" inputmode="numeric" placeholder="Automatic"><p class="hint">Leave empty to use the default basic. House rent, medical, conveyance and others are calculated automatically.</p></div>
      <div class="field"><label for="im">Effective from</label><input id="im" type="month"></div>
      <div class="btns"><button class="btn" id="inc" type="button">Save increment</button></div><div class="msg" id="imsg"></div></div></section>
      <section class="sec"><h2 class="sec-t">Current vs new</h2><div id="prevwrap"></div></section></div>
      <section class="sec"><div class="sec-head"><h2 class="sec-t">Increment history</h2><span class="count" id="hcount"></span></div><div id="hist"></div></section>`,
    init() {
      ["ia", "ib", "im", "imode"].forEach(i => $(i).oninput = prevInc);
      $("inc").onclick = async () => {
        const s = newStruct();
        if (!s || s.amt <= 0) return msg("imsg", "Enter an amount and a month. The new gross must be higher than the current gross.");
        if (s.badBasic) return msg("imsg", "Basic salary must be lower than the new gross salary.");
        const w = s.nw;
        try { Core.ingest(await Core.api("inc", [s.m, w.gross, w.basic, w.hr, w.med, w.conv, w.oth, s.amt, "Increment"])); $("ia").value = ""; $("ib").value = ""; incShown = SIZE; V.increment.render(); msg("imsg", "Saved. From " + Core.mName(s.m) + ": gross ৳ " + fmt(w.gross) + ", basic ৳ " + fmt(w.basic) + ".", true) }
        catch (e) { msg("imsg", e.message) }
      };
    },
    render() {
      if (!$("im").value) $("im").value = Core.ym(new Date());
      const I = S.INC.slice().reverse(), total = I.length, rows = I.slice(0, incShown);
      $("hcount").textContent = total ? total + (total == 1 ? " entry" : " entries") : "";
      $("hist").innerHTML = total ? `<div class="scroll glass"><table class="hist"><thead><tr><th>Effective from</th><th>Gross</th><th>Basic</th><th>Increase</th><th>Change</th><th>Note</th></tr></thead><tbody>${rows.map(incRow).join("")}</tbody></table></div>${loadMore(incShown, total, "more")}`
        : `<div class="card glass">${emptyBox("inbox", "No increments yet.")}</div>`;
      if ($("more")) $("more").onclick = () => { incShown += SIZE; V.increment.render() };
      prevInc();
    }
  };
  function newStruct() {
    const v = +$("ia").value, m = $("im").value, INC = S.INC; if (!v || !m || !INC.length) return null;
    const cur = Core.structFor(m) || Core.structFor(INC[INC.length - 1].from), mode = $("imode").value;
    const g = mode == "add" ? cur.gross + v : v, b = +$("ib").value || 0;
    return { m, old: cur, nw: Core.split(g, b), amt: g - cur.gross, badBasic: b > 0 && b >= g, auto: Core.split(g) };
  }
  function prevInc() {
    const s = newStruct(), box = $("prevwrap"); if (!box) return;
    $("ial").textContent = $("imode").value == "add" ? "Increment amount (৳)" : "New gross salary (৳)";
    $("ib").placeholder = s ? "Automatic: " + fmt(s.auto.basic) : "Automatic";
    if (!s) { box.innerHTML = `<div class="card glass">${emptyBox("increment", "Enter an amount and a month to preview the new salary.")}</div>`; return }
    if (s.badBasic) { box.innerHTML = `<div class="card glass">${emptyBox("increment", "Basic salary must be lower than the new gross salary (" + fmt(s.nw.gross) + ").")}</div>`; return }
    const o = s.old, w = s.nw, pe = x => Math.round(x.basic * Core.pct());
    box.innerHTML = `<div class="scroll glass"><table><thead><tr><th>Item</th><th>Current</th><th>New</th></tr></thead><tbody>` +
      [["Basic", "basic"], ["House rent", "hr"], ["Medical", "med"], ["Conveyance", "conv"], ["Others", "oth"]].map(([t, k]) => `<tr><td>${t}</td><td>${fmt(o[k])}</td><td>${fmt(w[k])}</td></tr>`).join("") +
      `<tr class="y"><td>Gross</td><td>${fmt(o.gross)}</td><td>${fmt(w.gross)}</td></tr><tr class="pfr"><td>Employee PF</td><td>${fmt(pe(o))}</td><td>${fmt(pe(w))}</td></tr><tr class="net"><td>Net pay</td><td>${fmt(o.gross - pe(o))}</td><td>${fmt(w.gross - pe(w))}</td></tr></tbody></table></div>`;
  }
  function incRow(r, i) {
    const prevG = r.gross - r.amt, pct = Core.isLocked() ? "\u2022\u2022\u2022" : r.amt > 0 && prevG > 0 ? (r.amt / prevG * 100).toFixed(1) + "%" : "—";
    const note = r.note === "Initial" ? "Starting salary" : esc(r.note || "");
    return `<tr${i == 0 ? ' class="hl"' : ""}><td>${Core.mName(r.from)}${i == 0 ? ' <span class="badge cur">Current</span>' : ""}</td><td>${fmt(r.gross)}</td><td>${fmt(r.basic)}</td><td>${r.amt ? `<span class="badge up">+৳ ${fmt(r.amt)}</span>` : "—"}</td><td>${pct}</td><td>${note}</td></tr>`;
  }

  /* ================= RECORDS ================= */
  let recShown = SIZE, armed = 0;
  const left = ms => { const m = Math.ceil(ms / 60000), h = Math.floor(m / 60); return h ? h + "h " + (m % 60) + "m" : m + " min" };
  V.records = {
    title: "Records",
    tpl: () => head("Records") + `<section class="sec"><h2 class="sec-t">Net pay trend</h2><div id="ntrend"></div></section><section class="sec"><div class="sec-head"><h2 class="sec-t">Salary history</h2><span class="count" id="rcount"></span></div><div id="rec"></div><div id="undoBox"></div></section>`,
    render() {
      const R = S.REC.slice().reverse(), total = R.length, rows = R.slice(0, recShown);
      const NT = S.REC.map(r => ({ label: Core.mName(r.m).replace(" 20", "'"), y: r.net }));
      $("ntrend").innerHTML = NT.length >= 2
        ? `<div class="card glass pad">${trendChart(NT, { locked: Core.isLocked(), color: "--indigo", label: "Net pay trend" })}</div>`
        : `<div class="card glass">${emptyBox("records", "Record a couple of months to see your net pay trend.")}</div>`;
      $("rcount").textContent = total ? total + (total == 1 ? " month" : " months") : "";
      $("rec").innerHTML = total ? `<div class="scroll glass"><table class="wide"><thead><tr><th>Month</th><th>Pay date</th><th>Gross</th><th>Basic</th><th>House rent</th><th>Medical</th><th>Conv.</th><th>Others</th><th>Employee PF</th><th>Company PF</th><th>Net pay</th><th>Total PF</th></tr></thead><tbody>` +
        rows.map((r, i) => `<tr${i == 0 ? ' class="hl"' : ""}><td>${Core.mName(r.m)}</td><td>${esc(r.date)}</td><td>${fmt(r.gross)}</td><td>${fmt(r.basic)}</td><td>${fmt(r.hr)}</td><td>${fmt(r.med)}</td><td>${fmt(r.conv)}</td><td>${fmt(r.oth)}</td><td>${fmt(r.emp)}</td><td>${fmt(r.co)}</td><td>${fmt(r.net)}</td><td>${fmt(r.ct)}</td></tr>`).join("") + `</tbody></table></div>${loadMore(recShown, total, "more")}`
        : `<div class="card glass">${emptyBox("records", `No records yet. Confirm a salary on <button class="lnk" type="button" data-go="home">Home</button> and it will appear here.`)}</div>`;
      if ($("more")) $("more").onclick = () => { recShown += SIZE; V.records.render() };
      const ub = $("undoBox"), ms = Core.undoLeft();
      if (!total || Core.isLocked()) ub.innerHTML = "";
      else if (ms > 0) { ub.innerHTML = `<div class="btns"><button class="btn ghost" id="undo" type="button">Undo last record</button></div><p class="hint">You can undo the latest record for ${left(ms)} more.</p><div class="msg" id="umsg"></div>`; bindUndo() }
      else ub.innerHTML = `<p class="lock-note">${ic("lock")}Records can only be undone within 24 hours of saving them, so the latest record is now locked.</p>`;
    }
  };
  function bindUndo() {
    const LABEL = "Undo last record", b = $("undo");
    b.onclick = async () => {
      const R = S.REC; if (!R.length) return;
      if (!armed) { armed = 1; b.textContent = `Remove ${Core.mName(R[R.length - 1].m)}? Click again to confirm`; setTimeout(() => { armed = 0; if ($("undo")) $("undo").textContent = LABEL }, 4000); return }
      armed = 0; b.textContent = LABEL;
      try { Core.ingest(await Core.api("undo")); V.records.render() } catch (e) { msg("umsg", e.message) }
    };
  }

  /* ================= PF ================= */
  V.pf = {
    title: "Provident Fund",
    tpl: () => head("Provident Fund") + `<div id="hero"></div><section class="sec"><h2 class="sec-t">PF growth</h2><div id="trend"></div></section><section class="sec"><h2 class="sec-t">PF by month</h2><div id="bars"></div></section><section class="sec"><h2 class="sec-t">If you resign</h2><div id="wd"></div><p class="hint">Contributions are calculated on Basic salary: Head Office 7% + 7%, everyone else 10% + 10%.</p></section>`,
    render() {
      $("hero").innerHTML = Core.heroHTML();
      const T = S.REC.map(r => ({ label: Core.mName(r.m).replace(" 20", "'"), y: r.ct }));
      $("trend").innerHTML = T.length >= 2
        ? `<div class="card glass pad">${trendChart(T, { locked: Core.isLocked(), color: "--jade", label: "PF growth trend" })}</div>`
        : `<div class="card glass">${emptyBox("pf", "Record a couple of months to see your PF balance grow.")}</div>`;
      const R = S.REC.slice(-12), mx = Math.max(1, ...R.map(r => r.emp + r.co));
      $("bars").innerHTML = R.length ? `<div class="card glass pad"><div class="bars">${R.map(r => `<div class="bar"><b>${fmt(r.emp + r.co)}</b><div class="st"><i class="c" style="height:${r.co / mx * 100}%"></i><i class="e" style="height:${r.emp / mx * 100}%"></i></div><span>${Core.mName(r.m).replace(" 20", "'")}</span></div>`).join("")}</div>
        <div class="legend"><span><span class="dot" style="background:var(--c1)"></span>Yours</span><span><span class="dot" style="background:var(--c3)"></span>Company</span></div></div>`
        : `<div class="card glass">${emptyBox("pf", "Record your first salary to see the monthly PF chart.")}</div>`;
      // PF milestones run from the PF start month (first recorded salary), never from the employee joining date — the two can differ.
      const l = Core.last(), t = l.ce + l.cc, j = Core.pfStartDate(), yrs = j ? (new Date() - j) / (365.25 * 864e5) : -1;
      const cur = yrs >= 5 ? 2 : yrs >= 3 ? 1 : yrs >= 0 ? 0 : -1, rc = i => i == cur ? ' class="hl"' : "";
      let h = `<div class="scroll glass"><table><thead><tr><th>Scenario</th><th>Yours</th><th>Company</th><th>Total</th></tr></thead><tbody>
        <tr${rc(0)}><td>Before 3 years</td><td>${fmt(l.ce)}</td><td>0</td><td>${fmt(l.ce)}</td></tr>
        <tr${rc(1)}><td>3 years or more</td><td>${fmt(l.ce)}</td><td>${fmt(l.cc * .5)}</td><td>${fmt(l.ce + l.cc * .5)}</td></tr>
        <tr${rc(2)}><td>5 years or more</td><td>${fmt(l.ce)}</td><td>${fmt(l.cc)}</td><td>${fmt(t)}</td></tr>`;
      if (j) { const a = new Date(j), b = new Date(j); a.setFullYear(a.getFullYear() + 3); b.setFullYear(b.getFullYear() + 5); h += `<tr><td>3 / 5 years completed on (from PF start)</td><td colspan="3">${a.toLocaleDateString("en-GB")} / ${b.toLocaleDateString("en-GB")}</td></tr>` }
      if (S.P.join) h += `<tr><td>Employee joining date</td><td colspan="3">${new Date(S.P.join).toLocaleDateString("en-GB")}</td></tr>`;
      $("wd").innerHTML = h + `</tbody></table></div>`;
    }
  };

  /* ================= SETTINGS ================= */
  let dirty = false;
  V.settings = {
    title: "Settings",
    tpl: () => head("Settings") + `<div class="narrow"><section class="sec"><h2 class="sec-t">Profile</h2><div class="card glass pad" id="prof">${profileForm()}<div class="btns"><button class="btn" id="saveprof" type="button">Save profile</button></div><div class="msg" id="pmsg"></div></div></section>
      <section class="sec"><h2 class="sec-t">Security</h2><div class="card glass pad"><p class="muted" style="margin:0 0 18px">Your session ends when you close the browser, and you will be asked to log in again.</p>
      <div class="row"><div class="field"><label for="po">Current password</label><input id="po" type="password" autocomplete="current-password"></div><div class="field"><label for="pn1">New password</label><input id="pn1" type="password" autocomplete="new-password"></div><div class="field"><label for="pn2">Confirm new password</label><input id="pn2" type="password" autocomplete="new-password"></div></div>
      <p class="hint">Use at least 6 characters. Changing your password logs out all other devices.</p>
      <div class="btns"><button class="btn" id="cpw" type="button">Change password</button><button class="btn ghost" id="lk" type="button">Logout</button></div><div class="msg" id="smsg"></div>
      <h3 class="sec-t" style="margin:30px 0 8px;font-size:16px">Secret key</h3><p class="muted" style="margin:0 0 16px">Your data is encrypted with your secret key. You can lock it right now, or switch to a new key whenever you like (your data is not touched).</p>
      <div class="row"><div class="field"><label for="nk">New secret key</label><input id="nk" type="password" autocomplete="off"></div><div class="field"><label for="nk2">Confirm new secret key</label><input id="nk2" type="password" autocomplete="off"></div></div>
      <div class="btns"><button class="btn" id="ck" type="button">Change secret key</button><button class="btn ghost" id="lnow" type="button">Lock now</button></div><div class="msg" id="kmsg"></div></div></section></div>`,
    init() {
      dirty = false; $("prof").addEventListener("input", () => dirty = true);
      $("lk").onclick = () => Core.logout();
      $("lnow").onclick = lockNow;
      $("ck").onclick = async () => {
        msg("kmsg", ""); const n = $("nk").value.trim();
        if (n.length < 6) return msg("kmsg", "Your secret key must be at least 6 characters.");
        if (n !== $("nk2").value.trim()) return msg("kmsg", "The two keys do not match.");
        $("ck").disabled = true;
        try { await Core.changeKey(n); $("nk").value = $("nk2").value = ""; msg("kmsg", "Secret key changed. Use it the next time you decrypt.", true) }
        catch (e) { msg("kmsg", e.message) }
        $("ck").disabled = false;
      };
      $("cpw").onclick = async () => {
        msg("smsg", ""); const o = $("po").value, n = $("pn1").value;
        if (!o || !n) return msg("smsg", "Enter your current and new password.");
        if (n !== $("pn2").value) return msg("smsg", "The new passwords do not match.");
        $("cpw").disabled = true;
        try { await Core.api("passwd", { old: o, new: n }); $("po").value = $("pn1").value = $("pn2").value = ""; msg("smsg", "Password updated.", true) }
        catch (e) { msg("smsg", e.code === "BAD_PASSWORD" ? "The current password is incorrect." : e.message) }
        $("cpw").disabled = false;
      };
      $("saveprof").onclick = async () => {
        msg("pmsg", "");
        try { Core.ingest(await Core.api("profile", readProfile())); dirty = false; fillWho(); msg("pmsg", "Profile saved.", true) } catch (e) { msg("pmsg", e.message) }
      };
    },
    render() {
      const lk = Core.isLocked(); ["pn", "pe", "pd", "pc", "pt", "pj", "ppd", "psb", "psh", "psm", "psc", "saveprof", "ck", "nk", "nk2", "lnow"].forEach(i => { if ($(i)) $(i).disabled = lk });
      if (dirty) return; const P = S.P;
      $("pn").value = P.name || ""; $("pe").value = P.empid || ""; $("pd").value = P.designation || ""; $("pc").value = P.company || ""; $("pt").value = P.pf || "7"; $("pj").value = P.join || "";
      fillSplit(P.payday || Core.CONFIG.PAYDAY, P.split || "");
    }
  };

  /* ================= START ================= */
  (async function start() {
    if (/^https?:$/.test(location.protocol)) { try { history.replaceState(history.state, "", location.pathname.replace(/index\.html$/, "") + location.search) } catch (e) {} }   // clean address bar
    if (!Auth.valid()) { Auth.clear(); go("login", { replace: true, force: true }); return }
    const h = await Core.hydrate();
    if (h === "locked") { Core.ingestDummy(); ready = true; go(history.state && history.state.v || "home", { replace: true, force: true }); if (Core.lockInfo().create) openUnlock(); return }
    if (h) { ready = true; go(history.state && history.state.v || "home", { replace: true, force: true }) }
    sync();
  })();
})();
