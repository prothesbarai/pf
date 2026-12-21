(() => {
  const C = window.Core, S = C.S, f = n => window.fmt(Math.round(n));
  const lk = () => C.isLocked(), money = n => lk() ? "••••••" : "৳ " + f(n), txt = v => lk() ? "••••" : v;
  const short = m => C.mName(m).replace(" 20", "'");
  // bars: PF balance (left axis); line: PF balance as % of annual gross (right axis)
  function chart() {
    const R = S.REC.slice(-24);
    if (!R.length) return `<div class="card glass pad">Record a salary to see your PF growth graph.</div>`;
    const W = 720, H = 280, L = 62, T = 14, w = W - L - 46, h = H - T - 34, step = w / Math.max(R.length, 6);
    const mx = Math.max(1, ...R.map(r => r.ct)) * 1.1, pc = R.map(r => r.gross ? r.ct / (r.gross * 12) * 100 : 0), pm = Math.max(1, ...pc) * 1.15;
    const x = i => L + step * i + step / 2, y = (v, m) => T + h - v / m * h;
    const grid = [0, .25, .5, .75, 1].map(k => `<line x1="${L}" x2="${L + w}" y1="${T + h - k * h}" y2="${T + h - k * h}"/><text x="${L - 8}" y="${T + h - k * h + 4}" text-anchor="end">${lk() ? "••" : f(mx * k)}</text><text x="${L + w + 8}" y="${T + h - k * h + 4}">${lk() ? "••" : (pm * k).toFixed(0) + "%"}</text>`).join("");
    const bars = R.map((r, i) => `<rect x="${x(i) - Math.min(step * .32, 18)}" y="${y(r.ct, mx)}" width="${Math.min(step * .64, 36)}" height="${r.ct / mx * h}" rx="4"><title>${short(r.m)}: ${money(r.ct)}</title></rect>`).join("");
    const lbl = R.map((r, i) => i % Math.ceil(R.length / 8) ? "" : `<text x="${x(i)}" y="${H - 10}" text-anchor="middle">${short(r.m)}</text>`).join("");
    return `<div class="card glass pad"><div class="gx"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="PF balance and share of annual gross by month">${grid}${bars}<polyline points="${pc.map((v, i) => x(i) + "," + y(v, pm)).join(" ")}"/>${lbl}</svg></div>
      <div class="legend"><span><span class="dot" style="background:var(--indigo)"></span>PF balance</span><span><span class="dot" style="background:var(--jade)"></span>% of annual gross</span></div></div>`;
  }
  const card = (c, k, v, s) => `<div class="kpi glass" style="--k:var(${c})"><span>${k}</span><b>${v}</b><small>${s}</small></div>`;
  const panel = (t, v, rows) => `<div class="card glass pad"><h3>${t}</h3>${v}<dl>${rows.map(([k, x]) => `<div><dt>${k}</dt><dd>${x}</dd></div>`).join("")}</dl></div>`;
  function html() {
    const l = C.last(), R = S.REC, start = C.pfStartDate(), now = new Date();
    const yrs = start ? (now - start) / (365.25 * 864e5) : 0, share = yrs >= 5 ? 1 : yrs >= 3 ? .5 : 0;
    const st = C.structFor(C.ym(now)) || { gross: 0, basic: 0 }, me = st.basic * C.pct(), co = st.basic * C.coPct();
    const fy = now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
    const year = R.filter(r => r.m >= fy + "-07").reduce((a, r) => a + r.emp + r.co, 0);
    const at = n => { if (!start) return "—"; const left = Math.max(0, n * 12 - R.length); return money(l.ct + left * (me + co)) };
    const first = S.INC[0], growth = first && first.gross ? (st.gross / first.gross - 1) * 100 : 0;
    const due = n => start ? txt(Math.max(0, Math.ceil((n - yrs) * 12)) + " months") : "—";
    return `<div class="banner">${[["Total PF balance", l.ct], ["You get if you resign today", l.ce + l.cc * share], ["Company share still locked", l.cc * (1 - share)]].map(([k, v]) => `<div><span>${k}</span><b>${money(v)}</b></div>`).join("")}</div>
      <div class="kpis">${card("--jade", "Your contribution", money(l.ce), money(me) + " a month")}${card("--gold", "Company contribution", money(l.cc), money(co) + " a month")}${card("--indigo", "This fiscal year (Jul–Jun)", money(year), "Both shares")}${card("--rose", "Months recorded", txt(R.length), txt(C.plan().name))}</div>
      <div class="panels">${panel("Vesting progress", `<div class="ring" style="--p:${lk() ? 0 : Math.min(100, yrs * 20)}"><b>${txt(share * 100 + "%")}</b></div>`, [["50% share in", due(3)], ["100% share in", due(5)]])}
      ${panel("Projected balance", `<p class="stat">${at(5)}</p><p class="muted">At 5 years, at today’s salary, without profit or interest</p>`, [["At 3 years", at(3)], ["Monthly total", money(me + co)]])}
      ${panel("Salary growth", `<p class="stat">${txt("+" + growth.toFixed(1) + "%")}</p><p class="muted">Since your starting salary</p>`, [["Current gross", money(st.gross)], ["Designation", txt(C.esc(C.designation()))]])}</div>`;
  }
  function timeline() {
    if (!S.INC.length) return `<div class="card glass pad">No history yet.</div>`;
    let d = S.P.designation || "";
    const items = S.INC.map((r, i) => { const old = d; if (r.des) d = r.des;
      return `<li><time>${C.mName(r.from)}</time><b>${i == 0 ? "Started" : r.des && r.des !== old ? (r.amt ? "Promotion and increment" : "Designation change") : "Increment"}</b>
        <span>${txt(C.esc(r.des && r.des !== old && i ? old + " to " + d : d))}</span><span>Gross ${money(r.gross)}${r.amt ? ", up " + money(r.amt) : ""}</span></li>` });
    return `<div class="card glass pad"><ol class="tl">${items.reverse().join("")}</ol></div>`;
  }
  window.Dash = { chart, html, timeline };
})();
