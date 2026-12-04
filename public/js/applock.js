import { h, modal, toast, field, isNative } from "./ui.js";
import { biometricStatus, biometricAuth } from "./nativebridge.js";

/* قفل التطبيق (أندرويد): PIN أو نمط، والبصمة اختيارية فوقهما. الإعدادات محلية على الجهاز فقط. */
const KEY = "golden.lock", OLD = "golden.pin";
const ls = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch {} } };
const hash = async (s, salt) => { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + ":" + s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join(""); };
function cfg() { try { const j = JSON.parse(ls.get(KEY) || "null"); if (j) return j; } catch {} const o = ls.get(OLD); if (o) { const [salt, hsh] = o.split(":"); return { type: "pin", salt, hash: hsh, bio: false }; } return null; }
const save = c => { ls.set(KEY, c ? JSON.stringify(c) : null); if (!c) ls.set(OLD, null); };
const enabled = () => !!cfg();
let locked = false, hiddenAt = 0, bioPlugin;

/* ───── البصمة ───── */
const BIO_MSG = { none_enrolled: "لا توجد بصمة مسجّلة على الجهاز — سجّل بصمتك من إعدادات الأندرويد ثم أعد المحاولة", no_hardware: "هذا الجهاز لا يحتوي قارئ بصمة", hw_unavailable: "قارئ البصمة غير متاح الآن، حاول لاحقًا", update_required: "الجهاز يحتاج تحديث أمني لتفعيل البصمة", unsupported: "هذه النسخة من التطبيق لا تدعم البصمة — ثبّت أحدث إصدار" };
async function bioAvailable() { return (await biometricStatus()).ok === true; }
async function bioAuth(reason = "افتح Golden بالبصمة") { try { await biometricAuth("Golden", reason); return true; } catch { return false; } }

/* ───── نمط 3×3 ───── */
function patternPad(onDone) {
  const dots = [...Array(9)].map((_, i) => h("i", { class: "pat-dot", "data-i": i })), svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"), line = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
  svg.setAttribute("class", "pat-svg"); line.setAttribute("class", "pat-line"); svg.append(line);
  const grid = h("div", { class: "pat-grid", dir: "ltr" }, svg, ...dots); let seq = [], drawing = false;
  const center = i => { const g = grid.getBoundingClientRect(), r = dots[i].getBoundingClientRect(); return [r.x - g.x + r.width / 2, r.y - g.y + r.height / 2]; };
  const paint = pt => { line.setAttribute("points", [...seq.map(center), ...(pt ? [pt] : [])].map(p => p.join(",")).join(" ")); dots.forEach((d, i) => d.classList.toggle("on", seq.includes(i))); };
  const at = e => { const el = document.elementFromPoint(e.clientX, e.clientY); const d = el?.closest?.(".pat-dot"); return d && grid.contains(d) ? +d.dataset.i : null; };
  const move = e => { if (!drawing) return; const i = at(e); if (i != null && !seq.includes(i)) seq.push(i); const g = grid.getBoundingClientRect(); paint([e.clientX - g.x, e.clientY - g.y]); };
  grid.addEventListener("pointerdown", e => { drawing = true; seq = []; grid.setPointerCapture?.(e.pointerId); move(e); e.preventDefault(); });
  grid.addEventListener("pointermove", move);
  const end = () => { if (!drawing) return; drawing = false; const s = seq.join(""); paint(null); const bad = seq.length < 4; grid.classList.toggle("bad", bad); setTimeout(() => { seq = []; paint(null); grid.classList.remove("bad"); }, 450); onDone(bad ? null : s); };
  grid.addEventListener("pointerup", end); grid.addEventListener("pointercancel", end);
  return grid;
}

/* ───── شاشة القفل ───── */
function lockScreen() {
  const c = cfg(); if (locked || !c) return; locked = true;
  const msg = h("small", { class: "pin-msg" }, c.type === "pattern" ? "ارسم النمط" : "أدخل رمز القفل"), ov = h("div", { class: "pin-overlay" });
  const open = () => { ov.remove(); locked = false; };
  const check = async s => { if (s != null && await hash(s, c.salt) === c.hash) return open(); msg.textContent = s == null ? "النمط قصير (4 نقاط على الأقل)" : (c.type === "pattern" ? "النمط غير صحيح" : "الرمز غير صحيح"); ov.classList.add("shake"); setTimeout(() => ov.classList.remove("shake"), 400); };
  let body;
  if (c.type === "pattern") body = patternPad(check);
  else {
    const dots = h("div", { class: "pin-dots" }, [0, 1, 2, 3].map(() => h("i"))); let v = "";
    const paint = () => [...dots.children].forEach((d, i) => d.classList.toggle("on", i < v.length));
    const press = async k => { if (k === "⌫") v = v.slice(0, -1); else if (v.length < 4) v += k; paint(); if (v.length === 4) { const t = v; v = ""; await check(t); paint(); } };
    body = h("div", { class: "pin-wrap" }, dots, h("div", { class: "pin-pad" }, ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "⌫"].map(k => k ? h("button", { type: "button", onClick: () => press(k) }, k) : h("span"))));
  }
  const tryBio = async () => { if (await bioAuth()) open(); };
  ov.append(h("h2", null, "Golden"), msg, body, c.bio ? h("button", { class: "pin-bio", type: "button", onClick: tryBio }, "🔓 البصمة") : null);
  document.body.append(ov); if (c.bio) setTimeout(tryBio, 350);
}
export function initAppLock() {
  if (!isNative || window.__lockInit) return; window.__lockInit = true;
  lockScreen();
  document.addEventListener("visibilitychange", () => { if (document.hidden) hiddenAt = Date.now(); else if (enabled() && Date.now() - hiddenAt > 30000) lockScreen(); });
}

/* ───── حوارات الإعداد ───── */
function askSecret(type, title) { /* يرجع السر (نص) أو null */
  return new Promise(res => {
    let done = false; const fin = v => { if (done) return; done = true; m.close(); res(v); };
    let inner, get = () => null, again;
    if (type === "pattern") { let first = null; const hint = h("small", { class: "muted" }, "ارسم نمطًا (4 نقاط على الأقل)"); again = h("div", { class: "twofa-box" }, hint, patternPad(s => { if (!s) { hint.textContent = "النمط قصير، حاول مرة أخرى"; return; } if (!first) { first = s; hint.textContent = "أعد رسم النمط للتأكيد"; } else if (first === s) fin(s); else { first = null; hint.textContent = "النمطان غير متطابقين، ابدأ من جديد"; } })); inner = again; }
    else { const a = h("input", { inputmode: "numeric", maxlength: "4", type: "password", dir: "ltr", class: "otp-input" }), b = h("input", { inputmode: "numeric", maxlength: "4", type: "password", dir: "ltr", class: "otp-input" }); inner = h("div", { class: "twofa-box" }, field("الرمز (4 أرقام)", a), field("تأكيد الرمز", b), h("button", { class: "btn gold block", type: "button", onClick: () => { if (!/^\d{4}$/.test(a.value) || a.value !== b.value) return toast("الرمزان غير متطابقين أو ليسا 4 أرقام", "err"); fin(a.value); } }, "تفعيل")); }
    const m = modal({ title, body: inner, onClose: () => fin(null) });
  });
}
function verifyCurrent(c, title) { /* يتحقق من الرمز/النمط الحالي */
  return new Promise(res => {
    let done = false; const fin = v => { if (done) return; done = true; m.close(); res(v); };
    const ok = async s => { if (s != null && await hash(s, c.salt) === c.hash) fin(true); else toast(c.type === "pattern" ? "النمط غير صحيح" : "الرمز غير صحيح", "err"); };
    let inner; if (c.type === "pattern") inner = h("div", { class: "twofa-box" }, h("small", { class: "muted" }, "ارسم النمط الحالي"), patternPad(ok));
    else { const a = h("input", { inputmode: "numeric", maxlength: "4", type: "password", dir: "ltr", class: "otp-input" }); inner = h("div", { class: "twofa-box" }, field("الرمز الحالي", a), h("button", { class: "btn gold block", type: "button", onClick: () => ok(a.value) }, "تأكيد")); }
    const m = modal({ title, body: inner, onClose: () => fin(false) });
  });
}

/** قسم قفل التطبيق داخل "حسابي" (أندرويد فقط) */
export function appLockSection() {
  if (!isNative) return null;
  const box = h("section", { class: "twofa-section" });
  async function enable(type) { const s = await askSecret(type, type === "pattern" ? "تفعيل القفل بنمط" : "تفعيل القفل برمز PIN"); if (!s) return; const salt = crypto.randomUUID(), old = cfg(); save({ type, salt, hash: await hash(s, salt), bio: !!old?.bio }); toast("تم تفعيل القفل"); render(); }
  async function toggleBio() {
    const c = cfg(); if (!c) return;
    if (c.bio) { save({ ...c, bio: false }); toast("تم إيقاف البصمة"); return render(); }
    { const st = await biometricStatus(); if (!st.ok) return toast(BIO_MSG[st.status] || "البصمة غير متاحة", "err"); }
    if (!(await bioAuth("تأكيد البصمة لتفعيلها"))) return toast("لم يتم التحقق من البصمة", "err");
    save({ ...c, bio: true }); toast("تم تفعيل الدخول بالبصمة"); render();
  }
  async function off() { const c = cfg(); if (!c) return; if (await verifyCurrent(c, "إلغاء القفل")) { save(null); toast("تم إلغاء القفل"); render(); } }
  function render() {
    const c = cfg(), st = h("small", { class: "muted" }, "جارٍ فحص البصمة…");
    biometricStatus().then(r => { st.textContent = r.ok ? "✔ البصمة متاحة على جهازك — فعّل قفلًا (PIN أو نمط) ثم اضغط «تفعيل البصمة»" : `البصمة: ${BIO_MSG[r.status] || "غير متاحة"}`; });
    box.replaceChildren(h("h3", null, "قفل التطبيق"), st,
      h("p", { class: "muted" }, c ? `مفعّل (${c.type === "pattern" ? "نمط" : "PIN"}${c.bio ? " + بصمة" : ""}) — يُطلب عند فتح التطبيق بعد 30 ثانية من تركه.` : "اطلب PIN أو نمطًا عند فتح التطبيق، ويمكنك إضافة البصمة فوقهما."),
      h("div", { class: "actions" },
        h("button", { class: `btn ${c ? "" : "gold"}`, type: "button", onClick: () => enable("pin") }, c?.type === "pin" ? "تغيير الـ PIN" : "قفل بـ PIN"),
        h("button", { class: "btn", type: "button", onClick: () => enable("pattern") }, c?.type === "pattern" ? "تغيير النمط" : "قفل بنمط"),
        c && h("button", { class: "btn", type: "button", onClick: toggleBio }, c.bio ? "إيقاف البصمة" : "تفعيل البصمة"),
        c && h("button", { class: "btn danger", type: "button", onClick: off }, "إلغاء القفل")));
  }
  render(); return box;
}
