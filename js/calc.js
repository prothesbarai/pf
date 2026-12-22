// Salary calculator. Saves nothing. Percentages come from the Sheet tabs "Structures" and "Plans".
(() => {
  const esc = Core.esc, COL = ["--c1", "--c2", "--c3", "--c4", "--c5"];
  const NAMES = ["Basic", "House rent", "Medical", "Conveyance", "Others"];
  const bdt = n => "৳ " + Math.round(n).toLocaleString("en-IN");
  const year = new Date().getFullYear();
  const keep = { total: "", s: "", p: "", from: year + "-01", to: year + "-12", cmp: "", inc: [] };
  let slip = null;
  const money = el => { const v = Math.min(1e11, +el.value.replace(/\D/g, "") || 0); el.value = v ? v.toLocaleString("en-IN") : ""; return v };
  const num = t => +String(t).replace(/\D/g, "") || 0;
  const parts = (total, s) => { const a = s.pct.map(v => Math.round(total * v / 100)); a.push(total - a.reduce((x, y) => x + y, 0)); return a };
  // Adds up every month of the range; an increment counts from its own month onward.
  function sum(base, s, p, to = keep.to) {
    const out = { a: [0, 0, 0, 0, 0], gross: 0, emp: 0, co: 0, take: 0, segs: [] };
    const n = span(keep.from, to); if (!n || !s || !base) return out;
    let [y, m] = keep.from.split("-").map(Number);
    for (let i = 0; i < Math.min(n, 600); i++) {
      const k = y + "-" + String(m).padStart(2, "0");
      const g = keep.inc.reduce((t, x) => x.m && x.m <= k ? t + num(x.amt) : t, base);
      const a = parts(g, s), emp = p ? Math.round(a[0] * p.emp / 100) : 0;
      let seg = out.segs[out.segs.length - 1];
      if (!seg || seg.g !== g) out.segs.push(seg = { g, a, emp, co: p ? Math.round(a[0] * p.co / 100) : 0, from: k, to: k, n: 0 });
      seg.to = k; seg.n++;
      a.forEach((v, j) => out.a[j] += v); out.gross += g; out.emp += emp; out.co += p ? Math.round(a[0] * p.co / 100) : 0; out.take += g - emp;
      if (++m > 12) { m = 1; y++ }
    }
    return out;
  }
  const months = n => n + (n === 1 ? " month" : " months");
  // [label, monthly, period total] rows for one salary period
  const segRows = x => [...NAMES.map((t, i) => [t, x.a[i], x.a[i] * x.n]), ["Gross", x.g, x.g * x.n, 1],
    ["Your PF", x.emp, x.emp * x.n], ["Company PF", x.co, x.co * x.n], ["Total PF", x.emp + x.co, (x.emp + x.co) * x.n], ["Take home", x.g - x.emp, (x.g - x.emp) * x.n, 1]];
  const allRows = R => [...NAMES.map((t, i) => [t, R.a[i]]), ["Gross", R.gross, 1], ["Your PF", R.emp], ["Company PF", R.co], ["Total PF", R.emp + R.co], ["Take home", R.take, 1]];
  const segHead = (x, i) => `${i ? "New salary" : "Salary"} ${bdt(x.g)}`;
  const segWhen = x => `${mName(x.from)} to ${mName(x.to)} (${months(x.n)})`;
  // Company share on resigning: 0% before 3 years, 50% from 3 years, 100% from 5 years (PF counted from the From month).
  function resign(R, n) {
    const pct = n >= 60 ? 100 : n >= 36 ? 50 : 0, got = Math.round(R.co * pct / 100);
    return { pct, got, total: R.emp + got, lost: R.co - got, next: n >= 60 ? "" : `${months((n >= 36 ? 60 : 36) - n)} more for ${n >= 36 ? 100 : 50}% company share` };
  }
  const resignRows = x => [["Your PF", x.r.emp], [`Company share (${x.pct}%)`, x.got], ["Company share you lose", x.lost], ["You receive", x.total, 1]];
  // Totals if the job continues for exactly 3 and 5 years from the From month, with the same salary and increments.
  function milestones(total, s, p) {
    const [y, m] = keep.from.split("-").map(Number);
    return [[36, 3], [60, 5]].map(([need, years]) => {
      const d = new Date(y, m - 1 + need - 1, 1), to = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"), R = sum(total, s, p, to);
      return Object.assign(resign(R, need), { need, years, to, emp: R.emp });
    });
  }
  function segHTML(R) {
    const tr = (cells, bold) => `<tr${bold ? ' class="b"' : ""}>${cells.map(c => `<td>${c}</td>`).join("")}</tr>`;
    return R.segs.map((x, i) => `<div class="seg"><h3>${segHead(x, i)}</h3><p>${segWhen(x)}</p><table>${tr(["Part", "Monthly", months(x.n)], 1)}${segRows(x).map(([t, m, v, bold]) => tr([t, bdt(m), bdt(v)], bold)).join("")}</table></div>`).join("")
      + `<div class="seg all"><h3>Combined total</h3><p>${mName(keep.from)} to ${mName(keep.to)}</p><table>${allRows(R).map(([t, v, bold]) => tr([t, bdt(v)], bold)).join("")}</table></div>`;
  }
  function incList() {
    $("cinc").innerHTML = keep.inc.map((x, i) => `<div class="inc" data-i="${i}"><input type="month" data-k="m" aria-label="Increment month" value="${esc(x.m)}"><input data-k="amt" inputmode="numeric" aria-label="Increment amount" placeholder="Amount" value="${esc(x.amt)}"><button type="button" aria-label="Remove increment">×</button></div>`).join("");
  }
  // inclusive month count; 0 when the range is incomplete or reversed
  const span = (a, b) => { if (!a || !b) return 0; const [y1, m1] = a.split("-").map(Number), [y2, m2] = b.split("-").map(Number); return Math.max(0, (y2 - y1) * 12 + m2 - m1 + 1) };
  const mName = v => { const [y, m] = v.split("-").map(Number); return new Date(y, m - 1, 1).toLocaleString("en-GB", { month: "short", year: "numeric" }) };
  let structs = [], plans = [];

  // Both tabs are plain (not encrypted), so the calculator also works while the app is locked.
  function read(tabs) {
    const rows = n => ((tabs && tabs[n]) || []).slice(1).filter(r => r[0] && r[1]);
    const s = rows("Structures").map(r => ({ id: String(r[0]), name: r[1], pct: r.slice(2, 6).map(Number) }))
      .filter(x => x.pct.length === 4 && x.pct.every(v => v >= 0) && x.pct.reduce((a, b) => a + b, 0) <= 100);
    const p = rows("Plans").map(r => ({ id: String(r[0]), name: r[1], emp: +r[2] || 0, co: +r[3] || 0 }));
    if (s.length) structs = s;
    if (p.length) plans = p;
  }
  function fill() {
    const opt = (id, list, label, hint, value) => {
      $(id).innerHTML = `<option value="">${list.length ? hint : "No options found in the Sheet"}</option>` + list.map(x => `<option value="${esc(x.id)}">${esc(label(x))}</option>`).join("");
      $(id).value = list.some(x => x.id === value) ? value : "";
    };
    opt("cs", structs, x => `${x.pct[0]}% basic, ${x.name}`, "Select salary %", keep.s);
    opt("cp", plans, x => `${x.emp}% + ${x.co}%, ${x.name}`, "Select PF %", keep.p);
    draw();
  }
  function draw() {
    const total = money($("ct")), other = money($("ccmp"));
    keep.total = $("ct").value; keep.cmp = $("ccmp").value; keep.s = $("cs").value; keep.p = $("cp").value;
    keep.from = $("cfrom").value; keep.to = $("cto").value;
    const n = span(keep.from, keep.to), label = n + (n === 1 ? " month" : " months");
    const s = structs.find(x => x.id === keep.s), p = plans.find(x => x.id === keep.p);
    let a = [0, 0, 0, 0, 0];
    if (s && total) a = parts(total, s);
    const emp = p ? Math.round(a[0] * p.emp / 100) : 0, co = p ? Math.round(a[0] * p.co / 100) : 0, ready = !!(s && total);
    const R = sum(total, s, p);
    $("cb").value = ready ? bdt(a[0]) : "";
    $("cpf").value = ready && p ? bdt(emp) : "";
    $("cnet").textContent = bdt(ready ? total - emp : 0);
    $("cnote").textContent = !total ? "Enter the total salary to begin." : !s ? "Now select a salary %." : !p ? "Select a PF % to deduct PF." : "Monthly, after your PF deduction.";
    $("cbar").innerHTML = a.map((v, i) => `<i style="width:${ready ? v / total * 100 : 0}%;background:var(${COL[i]})"></i>`).join("");
    $("crows").innerHTML = NAMES.map((n, i) => `<li><span><i style="background:var(${COL[i]})"></i>${n}</span><b>${bdt(a[i])}</b><em>${bdt(R.a[i])}</em></li>`).join("");
    $("chn").textContent = n ? label + " total" : "Range total";
    $("crange").innerHTML = n
      ? `<span>Take home, ${mName(keep.from)} to ${mName(keep.to)} (${label})</span><b>${bdt(R.take)}</b><span>Gross ${bdt(R.gross)}</span>`
      : `<span>Choose a start month, then an end month that is the same or later.</span>`;
    // comparison: same salary %, PF %, range and increments
    let rows = [];
    if (ready && other) {
      const b = parts(other, s), be = p ? Math.round(b[0] * p.emp / 100) : 0, bc = p ? Math.round(b[0] * p.co / 100) : 0, B = sum(other, s, p);
      rows = [["Monthly take home", total - emp, other - be], ["Monthly total PF", emp + co, be + bc], ["Range take home", R.take, B.take], ["Range total PF", R.emp + R.co, B.emp + B.co]];
    }
    const diff = v => (v > 0 ? "+" : v < 0 ? "−" : "") + bdt(Math.abs(v));
    $("ccmpout").innerHTML = rows.length ? `<table><tr><th></th><th>Salary 1</th><th>Salary 2</th><th>Difference</th></tr>${rows.map(([t, x, y]) => `<tr><td>${t}</td><td>${bdt(x)}</td><td>${bdt(y)}</td><td>${diff(y - x)}</td></tr>`).join("")}</table>` : "";
    slip = ready && n ? { total, other, a, R, emp, co, label, range: mName(keep.from) + " to " + mName(keep.to), s: s.pct[0] + "% basic, " + s.name, p: p ? p.emp + "% + " + p.co + "%" : "Not selected", rows, diff } : null;
    $("cpng").disabled = $("cpdf").disabled = $("cshare").disabled = $("cprintbtn").disabled = !slip;
    const multi = R.segs.length > 1;
    $("csingle").hidden = multi; $("cpfbox").hidden = multi; $("crange").hidden = multi;
    $("csegs").innerHTML = multi ? segHTML(R) : "";
    if (multi) { $("cb").value = R.segs.map(x => bdt(x.a[0])).join(" → "); $("cpf").value = p ? R.segs.map(x => bdt(x.emp)).join(" → ") : "" }
    const q = p && ready && n ? Object.assign(resign(R, n), { r: R }) : null;
    $("cresign").innerHTML = q ? `<div class="seg resign"><h3>If you resign after ${months(n)}</h3><p>${q.next || "Full company share earned"}</p><table>${resignRows(q).map(([t, v, b]) => `<tr${b ? ' class="b"' : ""}><td>${t}</td><td>${bdt(v)}</td></tr>`).join("")}</table></div><div class="msgrid">${milestones(total, s, p).map(x => { const left = Math.max(0, x.need - n); return Core.msCard(`At ${x.years} years you receive`, bdt(x.total), `Your PF ${bdt(x.emp)} + company ${x.pct}% ${bdt(x.got)}<br>${left ? months(left) + " left after " + mName(keep.to) : "Reached within your period"}. Completes ${mName(x.to)}`, n, x.need) }).join("")}</div>` : "";
    $("cpfbox").innerHTML = [["Your PF", emp], ["Company PF", co], ["Total PF", emp + co]]
      .map(([t, v], i) => `<div><span>${t}</span><b>${bdt(v)}</b><em>${bdt([R.emp, R.co, R.emp + R.co][i])} in ${label}</em></div>`).join("");
  }
  async function refresh() {
    try {
      const j = await (await fetch(Core.CONFIG.URL + "?token=" + encodeURIComponent(Auth.token()))).json();
      if (!j.error && $("ct")) { read(j); fill() }
    } catch (e) {}   // offline: the cached lists stay
  }
  // Draws the salary slip on a canvas; the PNG, PDF and share buttons all use it.
  function paint() {
    const d = slip, lines = [];
    const add = (t, x = "", y = "", bold) => lines.push([t, x, y, bold]);
    add("Salary structure", d.s); add("PF", d.p); add("Period", d.range + " (" + d.label + ")");
    keep.inc.filter(x => x.m && num(x.amt)).forEach(x => add("Increment from " + mName(x.m), "+" + bdt(num(x.amt))));
    d.R.segs.forEach((x, i) => {
      add(""); add(segHead(x, i) + ", " + segWhen(x), "", "", 1); add("Part", "Monthly", months(x.n), 1);
      segRows(x).forEach(([t, m, v, bold]) => add(t, bdt(m), bdt(v), bold));
    });
    if (d.R.segs.length > 1) { add(""); add("Combined total", "", "", 1); allRows(d.R).forEach(([t, v, bold]) => add(t, bdt(v), "", bold)) }
    if (d.emp) {
      const q = Object.assign(resign(d.R, span(keep.from, keep.to)), { r: d.R });
      add(""); add("If you resign after " + d.label, "", "", 1);
      resignRows(q).forEach(([t, v, b]) => add(t, bdt(v), "", b));
      const n = span(keep.from, keep.to), s = structs.find(x => x.id === keep.s), p = plans.find(x => x.id === keep.p);
      add(""); add("Milestone", "You receive", "Months left", 1);
      milestones(d.total, s, p).forEach(x => add(`${x.years} years (${x.pct}% company share)`, bdt(x.total), String(Math.max(0, x.need - n))));
    }
    if (d.rows.length) { add(""); add("Compared with " + bdt(d.other), "Salary 2", "Difference", 1); d.rows.forEach(([t, x, y]) => add(t, bdt(y), d.diff(y - x))) }
    const c = document.createElement("canvas"), W = 1000, H = 200 + lines.length * 46;
    c.width = W; c.height = H;
    const g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, W, H); g.fillStyle = "#0B1430"; g.fillRect(0, 0, W, 120);
    g.fillStyle = "#fff"; g.font = "700 36px Figtree, sans-serif"; g.fillText(Brand.name(), 50, 58, 900);
    g.font = "400 22px Figtree, sans-serif"; g.fillText("Salary slip (estimate)", 50, 94);
    lines.forEach(([t, x, y, bold], i) => {
      const top = 170 + i * 46;
      g.fillStyle = "#0B1430"; g.font = (bold ? 700 : 400) + " 23px Figtree, sans-serif";
      g.textAlign = "left"; g.fillText(t, 50, top, x || y ? 390 : 900);
      g.textAlign = "right"; g.fillText(x, y ? 700 : 950, top, y ? 240 : 500); g.fillText(y, 950, top, 230);
      if (t) { g.fillStyle = "#E3E7F0"; g.fillRect(50, top + 14, 900, 1) }
    });
    return c;
  }
  const save = (blob, name) => { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000) };
  const png = () => new Promise(r => paint().toBlob(r, "image/png"));
  // A one-page PDF holding the slip as a JPEG; no library needed.
  function pdf() {
    const c = paint(), img = atob(c.toDataURL("image/jpeg", .95).split(",")[1]), w = 595, h = Math.round(595 * c.height / c.width);
    const draw = `q ${w} 0 0 ${h} 0 0 cm /I Do Q`;
    const objs = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>",
      `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${w} ${h}]/Resources<</XObject<</I 4 0 R>>>>/Contents 5 0 R>>`,
      `<</Type/XObject/Subtype/Image/Width ${c.width}/Height ${c.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${img.length}>>\nstream\n${img}\nendstream`,
      `<</Length ${draw.length}>>\nstream\n${draw}\nendstream`];
    let out = "%PDF-1.4\n"; const at = [];
    objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n` });
    const x = out.length;
    out += `xref\n0 6\n0000000000 65535 f \n${at.map(o => String(o).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`;
    return new Blob([Uint8Array.from(out, ch => ch.charCodeAt(0))], { type: "application/pdf" });
  }
  function print() {
    const img = new Image(); img.id = "cprint";
    img.onload = () => window.print();
    $("cprint")?.remove(); img.src = paint().toDataURL(); document.body.appendChild(img);
  }
  async function share() {
    const file = new File([await png()], "salary-slip.png", { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) navigator.share({ files: [file] }).catch(() => {});
    else save(file, file.name);
  }

  window.Calc = {
    title: "Calculator",
    tpl: () => `<div class="page-head"><div><h1>Salary calculator</h1><p class="muted">Try any salary. Nothing here is saved.</p></div></div>
      <div class="calc">
        <section class="card glass pad">
          <div class="field"><label for="ct">Total salary (monthly)</label><div class="money"><span aria-hidden="true">৳</span><input id="ct" inputmode="numeric" autocomplete="off" placeholder="0"></div></div>
          <div class="pair even"><div class="field"><label for="cfrom">From month</label><input id="cfrom" type="month"></div>
          <div class="field"><label for="cto">To month</label><input id="cto" type="month"></div></div>
          <div class="field"><label>Increments</label><div id="cinc"></div><button type="button" class="btn ghost" id="cadd">Add increment</button></div>
          <div class="field"><label for="ccmp">Compare with another salary</label><input id="ccmp" inputmode="numeric" autocomplete="off" placeholder="Optional"></div>
          <div class="field"><label for="cs">Salary %</label><select id="cs"></select></div>
          <div class="field"><label for="cb">Basic salary</label><input id="cb" readonly placeholder="Calculated automatically"></div>
          <div class="pair"><div class="field"><label for="cp">PF %</label><select id="cp"></select></div>
          <div class="field"><label for="cpf">PF on this basic</label><input id="cpf" readonly placeholder="৳ 0"></div></div>
        </section>
        <section class="slip glass" aria-live="polite">
          <div id="csingle"><p class="lbl">Take home</p><p class="total" id="cnet"></p><p class="muted" id="cnote"></p>
          <div class="cbar" id="cbar" aria-hidden="true"></div>
          <div class="chead"><span>Part</span><span>Monthly</span><span id="chn"></span></div><ul id="crows"></ul>
          </div><div id="csegs"></div>
          <div class="crange" id="crange"></div>
          <div class="pfbox" id="cpfbox"></div>
          <div id="cresign"></div>
          <div class="ccmp" id="ccmpout"></div>
          <div class="btns"><button type="button" class="btn" id="cpdf">Download PDF</button><button type="button" class="btn ghost" id="cpng">Download image</button><button type="button" class="btn ghost" id="cshare">Share</button><button type="button" class="btn ghost" id="cprintbtn">Print</button></div>
        </section>
      </div>`,
    init() {
      $("ct").value = keep.total; $("cfrom").value = keep.from; $("cto").value = keep.to;
      $("ccmp").value = keep.cmp; incList();
      $("cadd").onclick = () => { keep.inc.push({ m: "", amt: "" }); incList() };
      $("cinc").oninput = e => { const el = e.target; if (el.dataset.k === "amt") money(el); keep.inc[el.closest(".inc").dataset.i][el.dataset.k] = el.value; draw() };
      $("cinc").onclick = e => { const b = e.target.closest("button"); if (b) { keep.inc.splice(b.parentNode.dataset.i, 1); incList(); draw() } };
      $("cpdf").onclick = () => save(pdf(), "salary-slip.pdf");
      $("cpng").onclick = async () => save(await png(), "salary-slip.png");
      $("cshare").onclick = share; $("cprintbtn").onclick = print;
      $("ccmp").oninput = $("ct").oninput = $("cfrom").onchange = $("cto").onchange = $("cs").onchange = $("cp").onchange = draw;
    },
    render() {
      try { read(JSON.parse(localStorage.getItem("spf.cache"))) } catch (e) {}
      fill(); refresh();
    }
  };
})();
