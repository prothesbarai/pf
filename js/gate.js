/* Session gate: loaded first in the <head> of every page. No page opens without a valid login. */
(function () {
  const TOKEN = "spf.token", HB = "spf.hb", COOKIE = "spf_session", GRACE = 150000;
  const LS = {
    get(k) { try { return localStorage.getItem(k) } catch (e) { return null } },
    set(k, v) { try { localStorage.setItem(k, v) } catch (e) {} },
    del(k) { try { localStorage.removeItem(k) } catch (e) {} }
  };
  const loginUrl = new URL("../pages/login.html", document.currentScript.src).href;

  // session cookie: cleared when the browser closes and shared across all tabs/windows
  const cookieOn = (() => { try { document.cookie = "spf_t=1; path=/; SameSite=Strict"; const ok = document.cookie.indexOf("spf_t=1") > -1; document.cookie = "spf_t=; path=/; max-age=0"; return ok } catch (e) { return false } })();
  const hasCookie = () => document.cookie.indexOf(COOKIE + "=1") > -1;
  const mark = () => { if (cookieOn) document.cookie = COOKIE + "=1; path=/; SameSite=Strict"; LS.set(HB, String(Date.now())) };
  // file:// has no cookies: fall back to a heartbeat written by any open tab
  const alive = () => cookieOn ? hasCookie() : (Date.now() - (+LS.get(HB) || 0) < GRACE);

  const Auth = {
    loginUrl,
    token: () => LS.get(TOKEN) || "",
    valid() { return !!this.token() && alive() },
    start(tok) { LS.set(TOKEN, tok); mark() },
    clear() {
      LS.del(TOKEN); LS.del(HB); LS.del("spf.cache");
      ["spf.key", "spf.demo", "spf.demoData"].forEach(k => { LS.del(k); try { sessionStorage.removeItem(k) } catch (e) {} });
      try { document.cookie = COOKIE + "=; path=/; max-age=0" } catch (e) {}
    },
    toLogin() { this.clear(); location.replace(loginUrl) },
    reveal() { document.documentElement.style.visibility = "" }
  };
  window.Auth = Auth;

  /* ---------- UI: premium loader overlay + toast ---------- */
  const css = `
.ldr{position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;background:rgba(8,13,28,.74);-webkit-backdrop-filter:blur(14px) saturate(1.2);backdrop-filter:blur(14px) saturate(1.2);opacity:0;visibility:hidden;transition:opacity .25s,visibility .25s}
.ldr.on{opacity:1;visibility:visible}
.ldr-card{display:flex;flex-direction:column;align-items:center;gap:24px;transform:scale(.92);transition:transform .4s cubic-bezier(.2,.9,.3,1.25)}
.ldr.on .ldr-card{transform:none}
.ldr-orb{position:relative;width:132px;height:132px}
.ldr-orb svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.ldr-orb .trk{fill:none;stroke:rgba(255,255,255,.09);stroke-width:3}
.ldr-orb .a1{fill:none;stroke:url(#ldg);stroke-width:4;stroke-linecap:round;stroke-dasharray:120 194;transform-origin:60px 60px;animation:ldr-spin 1.6s cubic-bezier(.5,.1,.5,.9) infinite}
.ldr-orb .a2{fill:none;stroke:url(#ldg);stroke-width:3;stroke-linecap:round;opacity:.5;stroke-dasharray:70 169;transform-origin:60px 60px;animation:ldr-spin 2.4s linear infinite reverse}
.ldr-coin{position:absolute;left:50%;top:50%;width:62px;height:62px;margin:-31px 0 0 -31px;border-radius:50%;display:flex;align-items:center;justify-content:center;font:800 30px/1 "Bricolage Grotesque","Figtree",system-ui,sans-serif;color:#4A3200;background:radial-gradient(circle at 30% 25%,#FFE9B3,#F2B138 55%,#B9811A);box-shadow:0 0 0 3px rgba(255,255,255,.13),0 12px 34px rgba(242,177,56,.38);animation:ldr-flip 2.6s ease-in-out infinite}
.ldr-dot{position:absolute;left:50%;top:50%;width:9px;height:9px;margin:-4.5px 0 0 -4.5px;border-radius:50%;animation:ldr-orbit 2.6s linear infinite}
.ldr-dot:nth-of-type(1){--r:0deg;background:#3DD6A3;box-shadow:0 0 12px #3DD6A3}
.ldr-dot:nth-of-type(2){--r:120deg;background:#7C93FF;box-shadow:0 0 12px #7C93FF}
.ldr-dot:nth-of-type(3){--r:240deg;background:#F2B138;box-shadow:0 0 12px #F2B138}
.ldr-t{margin:0;font:700 13px/1 "Figtree",system-ui,sans-serif;letter-spacing:.2em;text-transform:uppercase;background:linear-gradient(90deg,rgba(238,242,251,.4),#fff,rgba(238,242,251,.4));background-size:200% 100%;-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;animation:ldr-shim 1.8s linear infinite}
.ldr-bar{width:132px;height:3px;border-radius:9px;background:rgba(255,255,255,.1);overflow:hidden}
.ldr-bar i{display:block;width:40%;height:100%;border-radius:9px;background:linear-gradient(90deg,#3DD6A3,#7C93FF,#F2B138);animation:ldr-bar 1.3s ease-in-out infinite}
@keyframes ldr-spin{to{transform:rotate(360deg)}}
@keyframes ldr-orbit{from{transform:rotate(var(--r)) translateX(66px)}to{transform:rotate(calc(var(--r) + 360deg)) translateX(66px)}}
@keyframes ldr-flip{0%,30%{transform:rotateY(0)}70%,100%{transform:rotateY(360deg)}}
@keyframes ldr-shim{to{background-position:-200% 0}}
@keyframes ldr-bar{0%{transform:translateX(-100%)}100%{transform:translateX(250%)}}
@media (prefers-reduced-motion:reduce){.ldr-coin,.ldr-dot,.ldr-t,.ldr-orb .a2{animation:none}.ldr-orb .a1{animation-duration:3s}}
.tst{position:fixed;left:50%;bottom:calc(24px + env(safe-area-inset-bottom,0px));z-index:9998;transform:translate(-50%,16px);opacity:0;pointer-events:none;display:flex;align-items:center;gap:10px;padding:11px 18px;border-radius:99px;background:#0F1A33;color:#EEF2FB;font:600 14px "Figtree",system-ui,sans-serif;border:1px solid rgba(255,255,255,.14);box-shadow:0 12px 34px rgba(0,0,0,.3);transition:opacity .22s,transform .22s;max-width:calc(100vw - 32px)}
.tst.on{opacity:1;transform:translate(-50%,0)}
@media (max-width:720px){.tst{bottom:calc(88px + env(safe-area-inset-bottom,0px))}}
.tst .sp{width:14px;height:14px;border-radius:50%;border:2.5px solid #3DD6A3;border-right-color:transparent;animation:ldr-spin .7s linear infinite;flex:none}
.tst b{width:18px;height:18px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:12px;flex:none;color:#06261C;background:#3DD6A3}
.tst.err b{background:#F28AB0;color:#3A0A1A}`;
  const UI = (() => {
    let el, tst, shown = false, t0 = 0, timer = null, hideT = null, tT = null;
    const root = () => document.body || document.documentElement;
    function build() {
      if (el) return;
      const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
      el = document.createElement("div"); el.className = "ldr"; el.setAttribute("role", "status"); el.setAttribute("aria-live", "polite");
      el.innerHTML = '<div class="ldr-card"><div class="ldr-orb"><svg viewBox="0 0 120 120" aria-hidden="true"><defs><linearGradient id="ldg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3DD6A3"/><stop offset=".55" stop-color="#7C93FF"/><stop offset="1" stop-color="#F2B138"/></linearGradient></defs><circle class="trk" cx="60" cy="60" r="50"/><circle class="a1" cx="60" cy="60" r="50"/><circle class="a2" cx="60" cy="60" r="38"/></svg><span class="ldr-coin" aria-hidden="true">\u09F3</span><i class="ldr-dot"></i><i class="ldr-dot"></i><i class="ldr-dot"></i></div><p class="ldr-t" id="ldrT">Loading</p><div class="ldr-bar"><i></i></div></div>';
      root().appendChild(el);
      tst = document.createElement("div"); tst.className = "tst"; tst.setAttribute("role", "status"); root().appendChild(tst);
    }
    return {
      show(text, delay) {
        build(); clearTimeout(hideT); const set = () => { document.getElementById("ldrT").textContent = text || "Loading" };
        if (shown) { set(); return }
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => { timer = null; set(); el.classList.add("on"); shown = true; t0 = Date.now() }, delay == null ? 120 : delay);
      },
      hide() {
        if (timer) { clearTimeout(timer); timer = null }
        if (!shown) return;
        hideT = setTimeout(() => { el.classList.remove("on"); shown = false }, Math.max(0, 500 - (Date.now() - t0)));
      },
      toast(text, kind) {
        build(); clearTimeout(tT);
        tst.className = "tst on" + (kind === "err" ? " err" : "");
        tst.innerHTML = (kind === "ok" ? "<b>\u2713</b>" : kind === "err" ? "<b>!</b>" : '<span class="sp"></span>') + "<span></span>";
        tst.lastChild.textContent = text;
        if (kind !== "busy") tT = setTimeout(() => tst.classList.remove("on"), kind === "err" ? 4500 : 1700);
      },
      untoast() { if (tst) tst.classList.remove("on") }
    };
  })();
  window.UI = UI;

  const onLogin = /\/login\.html$/.test(location.pathname);
  if (onLogin) return;
  if (!Auth.valid()) { Auth.clear(); document.documentElement.style.visibility = "hidden"; location.replace(loginUrl); return }

  mark();
  setInterval(() => { if (Auth.token()) mark() }, 5000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && Auth.token()) mark() });
  // logging out in one tab logs out every tab
  window.addEventListener("storage", e => { if (e.key === TOKEN && !e.newValue) location.replace(loginUrl) });
})();
