// Settings > Company: edit what is stored in the Sheet's "Site" and "Plans" tabs.
(() => {
  const row = (p = { id: "", name: "", emp: "", co: "" }) => `<div class="row plan" data-id="${Core.esc(p.id)}">${[["name", "Plan name", p.name], ["emp", "Employee %", p.emp], ["co", "Company %", p.co]].map(([k, t, v]) => `<div class="field"><label>${t}<input data-k="${k}"${k === "name" ? "" : ' type="number" min="0" max="100" step="any"'} value="${Core.esc(String(v))}"></label></div>`).join("")}</div>`;
  const tpl = () => `<section class="sec"><h2 class="sec-t">Company</h2><div class="card glass pad"><div class="field"><label for="cn">Company name</label><input id="cn"></div>
    <div id="plist"></div><p class="hint">To remove a plan, clear its name.</p><div class="btns"><button class="btn ghost" id="padd" type="button">Add PF plan</button><button class="btn" id="csave" type="button">Save company settings</button></div><div class="msg" id="cmsg"></div></div></section>`;
  function init() {
    const fill = () => { $("cn").value = Brand.name(); $("plist").innerHTML = Core.plans().map(row).join(""); $("csave").disabled = $("padd").disabled = Core.isLocked() };
    fill();
    $("padd").onclick = () => $("plist").insertAdjacentHTML("beforeend", row());
    $("csave").onclick = async () => {
      const say = (t, ok) => { const m = $("cmsg"); m.textContent = t; m.className = ok ? "msg ok" : "msg" };
      const company = $("cn").value.trim();
      const plans = [...document.querySelectorAll(".plan")].map((el, i) => { const v = k => el.querySelector(`[data-k="${k}"]`).value.trim(); return [el.dataset.id || "p" + Date.now() + i, v("name"), v("emp"), v("co")] }).filter(p => p[1]);
      if (!company || !plans.length) return say("Enter a company name and at least one plan.");
      if (plans.some(p => p[2] === "" || p[3] === "")) return say("Enter both percentages for every plan.");
      $("csave").disabled = true;
      try {
        await Core.api("cms", { company, plans });
        Brand.set(company);
        Core.S.PLANS = plans.map(([id, name, emp, co]) => ({ id, name, emp: +emp, co: +co }));
        await Core.sync(true);
        fill(); say("Saved.", true);
      } catch (e) { say(e.message); $("csave").disabled = false }
    };
  }
  window.Cms = { tpl, init };
})();
