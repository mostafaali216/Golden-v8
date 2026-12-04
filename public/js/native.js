import { h, api, toast, apiUrl } from "./ui.js";

const cap = () => window.Capacitor, isNative = () => !!cap()?.isNativePlatform?.();
const cmp = (a, b) => { const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); } return 0; };

/** إشعارات الدفع (FCM) في تطبيق أندرويد: يطلب الإذن ويسجّل رمز الجهاز عند الخادم */
export async function initPush() {
  if (!isNative() || window.__pushInit) return; window.__pushInit = true;
  try {
    const P = cap().registerPlugin("PushNotifications");
    const perm = await P.requestPermissions(); if (perm.receive !== "granted") return;
    P.addListener("registration", t => api("POST", "/api/push/register", { token: t.value, platform: "android" }).catch(() => {}));
    P.addListener("registrationError", () => {});
    P.addListener("pushNotificationReceived", n => toast(`${n.title || ""} ${n.body || ""}`.trim()));
    P.addListener("pushNotificationActionPerformed", () => { window.dispatchEvent(new Event("golden:badges")); });
    await P.register();
  } catch { /* Firebase غير مُعدّ في هذا الإصدار: الإشعارات تعمل أثناء فتح التطبيق فقط */ }
}

/** تنبيه بوجود نسخة أحدث (APP_LATEST_ANDROID / APP_LATEST_DESKTOP على الخادم) */
export async function checkUpdate() {
  try {
    const app = window.GOLDEN_APP; if (!app) return;
    const v = await api("GET", "/api/app-version"), latest = v?.[app.target]; if (!latest || cmp(latest, app.version) <= 0) return;
    const bar = h("div", { class: "update-bar", role: "status" }, h("span", null, `يتوفر إصدار أحدث (${latest})`), v.url && h("a", { class: "btn sm gold", href: v.url, target: "_blank", rel: "noopener" }, "تحديث"), h("button", { class: "btn sm ghost", onClick: () => bar.remove() }, "لاحقًا"));
    document.body.append(bar);
  } catch {}
}

/** موقع الفني عند بدء العمل (اختياري، لا يوقف شيئًا لو رُفض) */
export function sendLocation(orderId) {
  if (!navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition(p => api("POST", `/api/orders/${orderId}/location`, { lat: p.coords.latitude, lng: p.coords.longitude }).catch(() => {}), () => {}, { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 });
}
