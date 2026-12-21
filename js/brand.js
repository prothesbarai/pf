// Company name lives in the Sheet ("Site" tab). It is public text, cached so it shows instantly.
(() => {
  const KEY = "spf.brand", DEF = "Salary & PF";
  let company = ""; try { company = localStorage.getItem(KEY) || "" } catch (e) {}
  const name = () => company || (window.Core && !Core.isLocked() && Core.S.P.company) || DEF;
  function apply() {
    document.querySelectorAll("#title,[data-brand]").forEach(el => el.textContent = name());
    const head = document.title.split(" · ");
    document.title = head.length > 1 ? head[0] + " · " + name() : name();
  }
  function set(v) { company = String(v || "").trim(); try { localStorage.setItem(KEY, company) } catch (e) {} apply() }
  async function load() {
    try { const j = await (await fetch(window.CONFIG.URL + "?site=1")).json(); if (typeof j.company === "string") set(j.company) } catch (e) {}
  }
  window.Brand = { name, apply, set, load };
  load();
})();
