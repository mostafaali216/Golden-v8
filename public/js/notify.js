import { h, api, modal, toast, icon, empty, fmtDateTime } from "./ui.js";
import { isNativeApp, systemNotify, permissionState, requestAllPermissions, openAppSettings } from "./nativebridge.js";

const ls = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
const GO = { leave: "#/leaves", advance: "#/finance", expense: "#/texp", low_stock: "#/stock", report: "#/backup", backup_failed: "#/backup", announcement: "#/ann", low_rating: "#/archive", urgent: "#/orders", incident: "#/orders", goal: "#/ann" };
const ICON = { leave: "team", advance: "finance", expense: "finance", low_stock: "box", urgent: "alert", incident: "alert", announcement: "bell" };
let timer = null, setBadge = () => {}, user = null, lastId = 0, key = "";

/** يطلب كل صلاحيات الأندرويد تلقائيًا عند أول تشغيل (كاميرا، ميكروفون، موقع، إشعارات، وسائط) */
export async function initPermissions() {
  if (!isNativeApp()) return;
  const NAMES = { camera: "الكاميرا", mic: "الميكروفون", location: "الموقع", notifications: "الإشعارات", media: "الصور والملفات" };
  const missing = st => Object.entries(NAMES).filter(([k]) => st && st[k] === false).map(([, v]) => v);
  let st = await permissionState(); if (!st || !missing(st).length) return;
  if (Date.now() - Number(ls.get("golden.permAsk") || 0) < 6 * 3600e3) return;   // لا نزعج المستخدم أكثر من مرة كل 6 ساعات
  ls.set("golden.permAsk", String(Date.now()));
  await requestAllPermissions(); st = await permissionState(); const left = missing(st);
  if (!left.length) return;
  const m = modal({ title: "صلاحيات ناقصة", body: h("div", null, h("p", null, "ليعمل التطبيق بكامل مزاياه (تصوير الإيصالات والسيريال، الموقع، الإشعارات) نحتاج: "), h("b", null, left.join("، ")), h("p", { class: "muted" }, "إن رفضتها سابقًا فعّلها من إعدادات التطبيق ▸ الأذونات.")), footer: [h("button", { class: "btn gold", type: "button", onClick: () => { m.close(); openAppSettings(); } }, "فتح إعدادات التطبيق"), h("button", { class: "btn", type: "button", onClick: () => m.close() }, "لاحقًا")] });
}

async function pollOnce(first) {
  let list; try { list = await api("GET", `/api/me/notifications?after=${first ? 0 : lastId}`); } catch { return; }
  if (!Array.isArray(list)) return;
  const unread = list.filter(n => !n.read_at);
  const maxId = list.reduce((m, n) => Math.max(m, n.id), lastId);
  if (!first) for (const n of unread.slice().reverse()) {
    if (n.id <= lastId) continue;
    toast(`${n.title}: ${n.message}`.slice(0, 160));
    if (isNativeApp()) systemNotify(n.title, n.message, n.id % 100000);
    else if (window.Notification?.permission === "granted") { try { new Notification(n.title, { body: n.message, icon: "/img/logo.png" }); } catch {} }
  }
  if (maxId > lastId) { lastId = maxId; ls.set(key, String(lastId)); window.dispatchEvent(new Event("golden:badges")); }
  if (first) { const all = await api("GET", "/api/me/notifications?after=0").catch(() => []); setBadge(all.filter(n => !n.read_at).length); } else setBadge(await countUnread());
}
async function countUnread() { try { return (await api("GET", "/api/me/notifications?after=0")).filter(n => !n.read_at).length; } catch { return 0; } }

export function startNotifications(u, onCount) {
  if (timer) return; user = u; if (onCount) { const prev = setBadge; setBadge = n => { prev(n); onCount(n); }; } key = `golden.nlast.${u.id}`; lastId = Number(ls.get(key) || 0);
  if (!isNativeApp() && window.Notification?.permission === "default") setTimeout(() => Notification.requestPermission?.().catch?.(() => {}), 4000);
  const first = !lastId; pollOnce(first).catch(() => {});
  timer = setInterval(() => pollOnce(false).catch(() => {}), 30_000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) pollOnce(false).catch(() => {}); });
}

export async function notificationsModal() {
  const body = h("div", { class: "notif-list" }, h("div", { class: "boot" }, h("span", { class: "spinner" })));
  const m = modal({ title: "الإشعارات", body });
  try {
    const list = await api("GET", "/api/me/notifications?after=0");
    body.replaceChildren(...(list.length ? list.map(n => h("button", { class: `notif ${n.read_at ? "" : "new"}`, type: "button", onClick: () => { m.close(); if (GO[n.type]) location.hash = GO[n.type]; } }, h("span", { class: "notif-ico" }, icon(ICON[n.type] || "bell", 18)), h("span", { class: "grow" }, h("b", null, n.title), h("small", null, n.message), h("em", null, fmtDateTime(n.created_at))))) : [empty("لا توجد إشعارات")]));
    if (list.some(n => !n.read_at)) { await api("POST", "/api/me/notifications/read").catch(() => {}); setBadge(0); }
  } catch (e) { body.replaceChildren(h("div", { class: "form-error" }, e.message)); }
}

/** زر الجرس بعدّاد غير المقروء (للإدارة في الموقع/الديسكتوب/الأندرويد) */
export function bellButton(cls = "icon-btn") {
  const dot = h("span", { class: "bell-dot", hidden: true }), b = h("button", { class: `${cls} notif-bell`, type: "button", title: "الإشعارات", "aria-label": "الإشعارات", onClick: () => notificationsModal() }, icon("bell", 20), dot);
  const prev = setBadge; setBadge = n => { dot.textContent = n > 99 ? "99+" : n; dot.hidden = !n; prev(n); };
  return b;
}
