import { h, icon, api, toast, apiUrl, getToken } from "./ui.js";
import { orderNo } from "./orderno.js";
import { queueAll, queueDel, queuePut, cacheSet } from "./offline.js";

/** تحميل الشغل: عند فتح التطبيق يُحمَّل كل جديد تلقائيًا (استلام إجباري) مع نافذة تقدّم لا تُغلق إلا بزر «تم» */
let showing = false;
function progressModal(count) {
  const bar = h("i", null), pct = h("b", { class: "wk-pct" }, "0%"), title = h("h2", null, "جاري تحميل الشغل الجديد…"), list = h("ul", { class: "wk-list" });
  const done = h("button", { class: "btn gold wk-done", disabled: true, type: "button" }, "تم");
  const card = h("div", { class: "wk-card", role: "alertdialog", "aria-modal": "true", "aria-label": "تحميل الشغل" },
    h("div", { class: "wk-head" }, h("span", { class: "wk-ico" }, icon("download", 22)), title, h("span", { class: "wk-count" }, `${count} ${count === 1 ? "زيارة جديدة" : count === 2 ? "زيارتان جديدتان" : "زيارات جديدة"}`)),
    h("div", { class: "wk-bar" }, bar), h("div", { class: "wk-row" }, pct, h("small", { class: "muted" }, "البيانات تُحفظ على جهازك لتعمل حتى بدون إنترنت")), list, done);
  const overlay = h("div", { class: "wk-overlay" }, card);
  document.body.append(overlay); document.body.classList.add("no-scroll");
  return {
    set(p) { bar.style.width = `${p}%`; pct.textContent = `${Math.round(p)}%`; },
    add(o) { list.append(h("li", null, icon("check", 14), h("span", null, `#${orderNo(o)} · ${o.customerName}`), h("small", null, [o.productType, o.applianceType].filter(Boolean).join(" · ")))); },
    finish() { title.textContent = `تم تحميل ${count} ${count === 1 ? "زيارة" : "زيارات"} ✓`; bar.style.width = "100%"; pct.textContent = "100%"; done.disabled = false; navigator.vibrate?.([30, 40, 30]); done.focus(); return new Promise(res => done.addEventListener("click", () => { overlay.remove(); document.body.classList.remove("no-scroll"); res(); }, { once: true })); },
  };
}

/** يرجع { items, doneToday, offline }؛ يعرض نافذة التحميل لو فيه شغل جديد */
export async function loadWork() {
  let res = await api("GET", "/api/orders/mine");
  if (res.__offline) return { items: res.items || [], doneToday: res.doneToday || 0, offline: true, at: res.__cachedAt };
  const ids = res.newIds || [], byId = new Map(res.items.map(o => [o.id, o]));
  const fresh = ids.map(i => byId.get(i)).filter(Boolean);
  // تخزين تفاصيل كل البلاغات المفتوحة للعمل بدون إنترنت (الجديد أولًا مع شريط تقدّم)
  const rest = res.items.filter(o => !ids.includes(o.id));
  if (fresh.length && !showing) {
    showing = true; const m = progressModal(fresh.length); let n = 0;
    for (const o of fresh) { try { await api("GET", `/api/orders/${o.id}`); } catch {} n++; m.add(o); m.set(n / fresh.length * 100); await new Promise(r => setTimeout(r, 220)); }
    await m.finish(); showing = false;
  }
  Promise.all(rest.map(o => api("GET", `/api/orders/${o.id}`).catch(() => {}))).then(() => api("GET", "/api/catalog").catch(() => {})).catch(() => {});
  api("GET", "/api/appliance-types").catch(() => {});
  return { items: res.items, doneToday: res.doneToday, offline: false, newCount: fresh.length };
}

/* مراقبة الشغل الجديد أثناء فتح قائمة المهام */
let timer = null;
export function startWorkWatch(onNew) { stopWorkWatch(); timer = setInterval(async () => { if (document.hidden || showing) return; try { const r = await api("GET", "/api/orders/mine"); if (r.newIds?.length) onNew(); } catch {} }, 25000); }
export function stopWorkWatch() { if (timer) clearInterval(timer); timer = null; }

/* رفع الزيارات المحفوظة بدون إنترنت */
let flushing = false;
export async function flushQueue() {
  if (flushing || !getToken?.() && !document.cookie) return; flushing = true;
  try {
    for (const j of await queueAll()) {
      let r; try { r = await fetch(apiUrl(j.path), { method: "POST", headers: { "Content-Type": "application/json", "X-Requested-With": "golden", ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}) }, body: JSON.stringify(j.body), credentials: getToken() ? "omit" : "same-origin" }); } catch { break; }
      if (r.ok || r.status === 409) { await queueDel(j.id); toast("تم رفع زيارة محفوظة بدون إنترنت ✓"); window.dispatchEvent(new Event("golden:queue")); }
      else if (r.status === 401) break;
      else { const d = await r.json().catch(() => ({})); if (!j.error) toast(`تعذر رفع زيارة محفوظة: ${d.message || r.status}`, "err"); await queuePut({ ...j, error: d.message || String(r.status) }); }
    }
  } finally { flushing = false; }
}
export async function queueSize() { try { return (await queueAll()).length; } catch { return 0; } }
export function initOfflineSync() {
  if (window.__offlineSync) return; window.__offlineSync = true;
  window.addEventListener("online", () => flushQueue()); setInterval(() => flushQueue(), 30000); setTimeout(flushQueue, 3000);
}

/** شريط حالة: بدون إنترنت / زيارات بانتظار الرفع */
export function offlineBanner() {
  const el = h("div", { class: "offline-banner", hidden: true });
  const paint = async () => { const n = await queueSize(), off = !navigator.onLine; el.hidden = !(off || n); el.replaceChildren(icon(off ? "wifi-off" : "upload", 16), h("span", null, off ? `بدون إنترنت — تعمل على البيانات المحملة${n ? ` · ${n} زيارة بانتظار الرفع` : ""}` : `${n} زيارة بانتظار الرفع…`)); };
  ["online", "offline", "golden:queue"].forEach(e => window.addEventListener(e, paint)); paint(); return el;
}
