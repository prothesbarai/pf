/* Vault: end-to-end encryption for every data cell (AES-GCM 256, WebCrypto).
 *
 *  - One random Data Key (DEK) encrypts all cells. The Sheet and the browser cache only ever hold ciphertext.
 *  - The DEK is stored "wrapped" (encrypted) with a key derived from YOUR secret key, which you type in the app.
 *    The secret key is never sent to the server and never stored anywhere.
 *  - Decrypting once unlocks everything. The unlocked DEK is kept in localStorage so every tab of this browser can read the data;
 *    it is removed on logout, on "Lock now", and when the browser has been closed (see gate.js).
 *  - Changing your secret key only re-wraps the DEK. No data cell is touched.
 */
(function () {
  const te = new TextEncoder(), td = new TextDecoder();
  const KEYN = "spf.key", CELL = "enc1.", WRAP = "v2.", ITERS = { "v1.": 150000, "v2.": 600000 };
  const PLAIN_COL = { Records: 14 };       // "Recorded At" timestamp stays readable: the server needs it for the 24h undo rule
  let DEK = null;

  const SS = {      // localStorage: shared by every tab of this browser
    get(k) { try { return localStorage.getItem(k) } catch (e) { return null } },
    set(k, v) { try { localStorage.setItem(k, v) } catch (e) {} },
    del(k) { try { localStorage.removeItem(k) } catch (e) {} }
  };
  const fail = (code, msg) => Object.assign(new Error(msg || code), { code });
  const subtle = () => {
    if (!(window.crypto && crypto.subtle)) throw fail("NO_CRYPTO", "This browser cannot encrypt data. Open the app over https:// or from localhost.");
    return crypto.subtle;
  };
  const rnd = n => crypto.getRandomValues(new Uint8Array(n));
  const b64 = u => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s) };
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const importDek = raw => subtle().importKey("raw", raw, "AES-GCM", true, ["encrypt", "decrypt"]);

  /* ---------- Daily Key -> wrapping key ---------- */
  async function kek(pass, salt, iter) {
    const m = await subtle().importKey("raw", te.encode(pass), "PBKDF2", false, ["deriveKey"]);
    return subtle().deriveKey({ name: "PBKDF2", salt, iterations: iter, hash: "SHA-256" }, m, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }
  async function wrap(raw, pass) {
    const salt = rnd(16), iv = rnd(12), k = await kek(pass, salt, ITERS[WRAP]);
    const ct = new Uint8Array(await subtle().encrypt({ name: "AES-GCM", iv }, k, raw));
    const o = new Uint8Array(28 + ct.length); o.set(salt); o.set(iv, 16); o.set(ct, 28);
    return WRAP + b64(o);
  }
  async function unwrap(blob, pass) {
    const ver = blob.slice(0, 3), o = unb64(blob.slice(3)), k = await kek(pass, o.slice(0, 16), ITERS[ver] || ITERS["v2."]);
    return new Uint8Array(await subtle().decrypt({ name: "AES-GCM", iv: o.slice(16, 28) }, k, o.slice(28)));
  }

  /* Opens the vault with the secret key you typed.
     opt = { key, prev, vault }  (prev: optional older key, used when you are switching to a new key)
     - vault empty  -> first time: a new Data Key is created and locked with `key`
     - key works    -> unlocked, returns null
     - prev works   -> unlocked and re-wrapped with the new `key`
     Returns null, or { vault, base, commit } when a new wrapped vault must be uploaded (call commit() after the server saved it). */
  async function unlock(o) {
    const key = String(o.key || "").trim(), prev = String(o.prev || "").trim(), cur = o.vault || "";
    if (!key) throw fail("NO_KEY");
    let raw = null, store = false;
    if (!cur) { raw = rnd(32); store = true }
    else {
      try { raw = await unwrap(cur, key); store = cur.indexOf(WRAP) !== 0 }          // older vault format gets upgraded
      catch (e) { if (prev && prev !== key) { try { raw = await unwrap(cur, prev); store = true } catch (e2) {} } }
      if (!raw) throw fail("KEY_MISMATCH");
    }
    if (store && key.length < 6) throw fail("WEAK_KEY");
    const k = await importDek(raw);
    const commit = () => { DEK = k; SS.set(KEYN, b64(raw)) };
    if (!store) { commit(); return null }
    return { vault: await wrap(raw, key), base: cur, commit };
  }
  // while unlocked: lock the same Data Key with a new secret key
  async function rewrap(newKey) {
    if (!DEK) throw fail("LOCKED_VAULT");
    newKey = String(newKey || "").trim();
    if (newKey.length < 6) throw fail("WEAK_KEY");
    return wrap(new Uint8Array(await subtle().exportKey("raw", DEK)), newKey);
  }

  /* ---------- cells ---------- */
  async function enc(v) {
    v = v == null ? "" : String(v);
    if (v === "") return "";
    if (!DEK) throw fail("LOCKED_VAULT");
    const iv = rnd(12), ct = new Uint8Array(await subtle().encrypt({ name: "AES-GCM", iv }, DEK, te.encode(v)));
    const o = new Uint8Array(12 + ct.length); o.set(iv); o.set(ct, 12);
    return CELL + b64(o);
  }
  async function dec(v) {
    v = v == null ? "" : String(v);
    if (v.indexOf(CELL) !== 0) return v;                                   // legacy plain value
    if (!DEK) throw fail("LOCKED_VAULT");
    const o = unb64(v.slice(CELL.length));
    return td.decode(await subtle().decrypt({ name: "AES-GCM", iv: o.slice(0, 12) }, DEK, o.slice(12)));
  }

  // { Profile: [[header], ...rows], Increments: [...], Records: [...] } -> same shape, header rows untouched
  async function mapTabs(d, fn) {
    const names = Object.keys(d || {});
    const res = await Promise.all(names.map(async n => {
      const rows = d[n]; if (n === "Plans" || n === "Structures" || !Array.isArray(rows)) return rows;
      const pc = PLAIN_COL[n];
      return Promise.all(rows.map((r, i) => i === 0 ? r : Promise.all(r.map((c, j) => j === pc ? c : fn(c)))));
    }));
    const out = {}; names.forEach((n, i) => out[n] = res[i]);               // keep key order stable
    return out;
  }
  // true if any data cell is not encrypted yet (old plain data)
  function hasPlain(d) {
    return Object.keys(d || {}).some(n => n !== "Plans" && n !== "Structures" && Array.isArray(d[n]) && d[n].some((r, i) => i > 0 && r.some((c, j) => j !== PLAIN_COL[n] && c !== "" && c != null && String(c).indexOf(CELL) !== 0)));
  }

  // encrypt the payload of a queued write so even the offline queue only holds ciphertext
  async function encOp(a, data) {
    if (a === "profile") { const o = {}; for (const k of Object.keys(data)) o[await enc(k)] = await enc(data[k]); return o }
    if (a === "inc" || a === "rec") return Promise.all(data.map(enc));
    return data;
  }

  async function restore() {
    if (DEK) return true;
    const k = SS.get(KEYN); if (!k) return false;
    try { DEK = await importDek(unb64(k)); return true } catch (e) { SS.del(KEYN); return false }
  }
  function forget() { DEK = null; SS.del(KEYN) }      // lock: removes the key for every tab
  function drop() { DEK = null }                         // only this tab's memory (another tab locked)

  window.Vault = { unlock, rewrap, restore, forget, drop, ready: () => !!DEK, enc, dec, encOp, hasPlain, encTabs: d => mapTabs(d, enc), decTabs: d => mapTabs(d, dec) };
})();
