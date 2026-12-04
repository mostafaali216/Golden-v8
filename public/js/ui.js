import { saveToDownloads, openSaved, mimeFor } from "./nativebridge.js";
/* أدوات واجهة صغيرة بلا مكتبات */

/* ───── وضع التطبيقات (أندرويد/ويندوز): الواجهة محلية والاتصال بنفس خادم الموقع عبر Bearer token ───── */
const safeStore = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} } };
export const isNative = !!(window.Capacitor?.isNativePlatform?.() || window.goldenDesktop?.bundled);
export const getServer = () => isNative ? String(safeStore.get("golden_server") || window.GOLDEN_DEFAULT_SERVER || "").replace(/\/+$/, "") : "";
export const setServer = v => safeStore.set("golden_server", String(v || "").trim().replace(/\/+$/, "") || null);
export const getToken = () => isNative ? safeStore.get("golden_token") : null;
export const setToken = v => safeStore.set("golden_token", v || null);
export const apiUrl = p => getServer() + p;
const blobCache = new Map();
/** في وضع التطبيق لا تُرسل الكوكيز عبر الأصول، فنجلب الوسائط بـ Authorization ونعرضها كـ blob */
export async function mediaBlobUrl(path) {
  if (!isNative || !String(path).startsWith("/api/")) return path;
  if (blobCache.has(path)) return blobCache.get(path);
  const task = fetch(apiUrl(path), { headers: { Authorization: `Bearer ${getToken() || ""}`, "X-Requested-With": "golden" } }).then(async r => { if (!r.ok) throw new Error("media"); return URL.createObjectURL(await r.blob()); });
  blobCache.set(path, task); task.catch(() => blobCache.delete(path));
  return task;
}
export const clearMediaCache = () => { blobCache.forEach(p => p.then(u => URL.revokeObjectURL(u)).catch(() => {})); blobCache.clear(); };

import { cacheKeyOk, cacheGet, cacheSet, cacheClear, queueAdd } from "./offline.js";
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2).toLowerCase(), typeof v === "function" ? ev => v.call(el, new Proxy(ev, { get: (t, p) => p === "currentTarget" ? el : (typeof t[p] === "function" ? t[p].bind(t) : t[p]) })) : v); /* currentTarget يبقى صالحًا بعد await */
    else if (k === "style") el.style.cssText = v;
    else if (k === "src" && isNative && typeof v === "string" && v.startsWith("/api/")) mediaBlobUrl(v).then(u => { el.src = u; }).catch(() => el.dispatchEvent(new Event("error")));
    else if (k === "value") el.value = v;
    else if (k === "checked" || k === "disabled" || k === "selected" || k === "hidden" || k === "required") el[k] = !!v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  const add = k => { if (k == null || k === false) return; if (Array.isArray(k)) return k.forEach(add); el.append(k.nodeType ? k : document.createTextNode(String(k))); };
  kids.forEach(add);
  return el;
}

const ICONS = {
  search: "m21 21-4.3-4.3M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15z",
  "wifi-off": "M2 8.8a15 15 0 0 1 4.2-2.6M22 8.8A15 15 0 0 0 9 5.3M5 12.9a10 10 0 0 1 5-2.7M19 12.9a10 10 0 0 0-3-2.1M8.5 16.4a5 5 0 0 1 7 0M12 20h.01M2 2l20 20",
  dashboard: "M3 13h8V3H3zm0 8h8v-6H3zm10 0h8V11h-8zm0-18v6h8V3z",
  orders: "M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M9 5a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2m-6 9 2 2 4-4",
  followup: "M9 12l2 2 4-4m6 2a9 9 0 1 1-18 0 9 9 0 0 1 18 0z",
  team: "M17 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m18 0v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0z",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7.5 7.5 0 0 0-2-1.2L14.5 3h-4l-.4 2.6a7.5 7.5 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7.5 7.5 0 0 0 2 1.2l.4 2.6h4l.4-2.6a7.5 7.5 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z",   eraser: "M20 20H9l-5-5a2 2 0 010-3L13 3a2 2 0 013 0l5 5a2 2 0 010 3l-8 9M7 11l6 6",   calendar: "M3 4h18v18H3zM16 2v4M8 2v4M3 10h18",   archive: "M21 8v13H3V8M1 3h22v5H1zM10 12h4", finance: "M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6", complaint: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z", chart: "M18 20V10M12 20V4M6 20v-6", store: "M3 9l9-6 9 6v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM9 21V12h6v9", upload: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12", download: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3",
  send: "M22 2 11 13M22 2l-7 20-4-9-9-4z", mic: "M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v3M8 22h8",
  paperclip: "m21.4 11-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5", smile: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01",
  reply: "M9 14 4 9l5-5M4 9h10a6 6 0 0 1 6 6v3", forward: "m15 14 5-5-5-5M20 9H10a6 6 0 0 0-6 6v3", trash: "M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6",
  edit: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z", copy: "M9 9h11v11H9zM5 15H4V4h11v1", info: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01",
  pinned: "M12 17v5M9 3h6l-1 7 3 3H7l3-3z", mute: "M11 5 6 9H2v6h4l5 4zM22 9l-6 6M16 9l6 6", more: "M12 5h.01M12 12h.01M12 19h.01", chev: "m6 9 6 6 6-6",
  file: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h5", image: "M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM21 15l-5-5L5 21",
  play: "M6 4l14 8-14 8z", pause: "M6 4h4v16H6zM14 4h4v16h-4z", userplus: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM19 8v6M22 11h-6",
  chat: "M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8z",
  video: "M23 7l-7 5 7 5zM1 5h15v14H1z", arrowdown: "M12 5v14M5 12l7 7 7-7", users: "M17 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM21 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8",
  bell: "M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0", select: "M9 12l2 2 4-4M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z", wallet: "M20 12V8H6a2 2 0 0 1 0-4h12v4M4 6v12a2 2 0 0 0 2 2h14v-4M18 12a2 2 0 0 0 0 4h4v-4z",
  plus: "M12 5v14M5 12h14", search: "m21 21-4.3-4.3M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z", x: "M6 6l12 12M18 6 6 18",
  logout: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4m7 14 5-5-5-5m5 5H9", menu: "M4 6h16M4 12h16M4 18h16",
  phone: "M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z",
  pin: "M12 21s-7-6.2-7-11a7 7 0 1 1 14 0c0 4.8-7 11-7 11zm0-8a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", camera: "M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  check: "M20 6 9 17l-5-5", alert: "M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z", back: "m9 6 6 6-6 6", box: "M21 8 12 3 3 8m18 0v8l-9 5m9-13-9 5m0 8-9-5V8m9 5v8M3 8l9 5", user: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2m12-14a4 4 0 1 1-8 0 4 4 0 0 1 8 0z", wrench: "M14.7 6.3a4 4 0 0 0 5 5L21 12.6 12.6 21a2.1 2.1 0 0 1-3-3L18 9.6zM8 8 4 4", lock: "M7 11V7a5 5 0 0 1 10 0v4M5 11h14v10H5z", clock: "M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0z",
};
export function icon(name, size = 18) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("width", size); s.setAttribute("height", size); s.setAttribute("fill", "none"); s.setAttribute("stroke", "currentColor"); s.setAttribute("stroke-width", "2"); s.setAttribute("stroke-linecap", "round"); s.setAttribute("stroke-linejoin", "round"); s.setAttribute("aria-hidden", "true");
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path"); p.setAttribute("d", ICONS[name] || ICONS.box); s.append(p); return s;
}

export function toast(msg, kind = "ok") {
  const t = h("div", { class: `toast ${kind}`, role: "status" }, msg);
  document.getElementById("toasts").append(t);
  setTimeout(() => t.classList.add("out"), 3800); setTimeout(() => t.remove(), 4300);
}

export async function api(method, path, body) {
  let r; const isVisitPost = method === "POST" && /^\/api\/orders\/\d+\/visit$/.test(path);
  const token = getToken();
  if (isNative && !getServer()) throw new Error("حدد عنوان الخادم أولًا");
  try { r = await fetch(apiUrl(path), { method, headers: { "Content-Type": "application/json", "X-Requested-With": "golden", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined, credentials: isNative ? "omit" : "same-origin" }); }
  catch {
    // بدون إنترنت: القراءة من الكاش، وحفظ الزيارة في الطابور لترفع تلقائيًا
    if (method === "GET" && cacheKeyOk(path)) { const c = cacheGet(path); if (c) return Array.isArray(c.data) ? Object.assign([...c.data], { __offline: true }) : { ...c.data, __offline: true, __cachedAt: c.at }; }
    if (isVisitPost) { await queueAdd({ path, body }); window.dispatchEvent(new Event("golden:queue")); return { queued: true, offline: true }; }
    throw new Error("تعذر الاتصال بالخادم. تحقق من الإنترنت.");
  }
  const data = await r.json().catch(() => ({}));
  if (r.ok && method === "GET" && cacheKeyOk(path)) cacheSet(path, data);
  if (path === "/api/auth/login" && data.token) setToken(data.token);
  if (path === "/api/auth/change-password" && data.token) setToken(data.token);
  if (path === "/api/auth/logout") { setToken(null); clearMediaCache(); cacheClear(); }
  if (!r.ok) { const e = new Error(data.message || "حدث خطأ"); e.status = r.status; if (r.status === 401 && path !== "/api/auth/login") window.dispatchEvent(new Event("golden:unauth")); throw e; }
  return data;
}

/** نافذة منبثقة أو درج جانبي. ترجع { close, body } */
export function modal({ title, subtitle, side = false, wide = false, body, footer, onClose }) {
  const close = () => { overlay.remove(); document.removeEventListener("keydown", onKey); document.body.classList.remove("no-scroll"); onClose?.(); };
  const onKey = e => { if (e.key === "Escape") close(); };
  const box = h("div", { class: `modal ${side ? "side" : ""} ${wide ? "wide" : ""}`, role: "dialog", "aria-modal": "true", "aria-label": title },
    h("header", { class: "modal-head" }, h("div", null, subtitle && h("span", { class: "eyebrow" }, subtitle), h("h2", null, title)), h("button", { class: "icon-btn", "aria-label": "إغلاق", onClick: close }, icon("x"))),
    h("div", { class: "modal-body" }, body), footer && h("footer", { class: "modal-foot" }, footer));
  const overlay = h("div", { class: "overlay", onMousedown: e => { if (e.target === overlay) close(); } }, box);
  document.body.append(overlay); document.body.classList.add("no-scroll"); document.addEventListener("keydown", onKey);
  return { close, body: box.querySelector(".modal-body"), box };
}

export function confirmBox(message, { okText = "تأكيد", danger = false } = {}) {
  return new Promise(res => {
    let settled = false;
    const done = v => { if (settled) return; settled = true; m.close(); res(v); };
    const m = modal({ title: "تأكيد الإجراء", body: h("p", { class: "confirm-text" }, message), onClose: () => { if (!settled) { settled = true; res(false); } },
      footer: [h("button", { class: "btn ghost", onClick: () => done(false) }, "إلغاء"), h("button", { class: `btn ${danger ? "danger" : "gold"}`, onClick: () => done(true) }, okText)] });
  });
}

export const fmtDate = v => v ? new Date(v.includes("T") || v.includes("Z") ? v : v.replace(" ", "T") + "Z").toLocaleDateString("ar-EG-u-nu-latn", { day: "numeric", month: "short", year: "numeric" }) : "غير محدد";
export const fmtDateTime = v => v ? new Date(v.includes("T") ? v : v.replace(" ", "T") + "Z").toLocaleString("ar-EG-u-nu-latn", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
export const fmtNum = n => Number(n || 0).toLocaleString("en-US");
export const STATUS_TONE = { new: "gold", assigned: "blue", in_progress: "blue", pending_followup: "violet", completed: "green", not_completed: "red", postponed: "violet", cancelled: "red", needs_parts: "gold", parts_available: "teal" };
export const statusBadge = (s, label) => h("span", { class: `badge ${STATUS_TONE[s] || "gray"}` }, label);
/** دفع حدث بثّ لحظي (SSE عبر fetch حتى تعمل ترويسة Authorization) مع إعادة اتصال تلقائية */
export function openStream(path, onEvent, onState) {
  let stop = false, controller = null, retry = 1500;
  (async function loop() {
    while (!stop) {
      controller = new AbortController();
      try {
        const token = getToken();
        const r = await fetch(apiUrl(path), { headers: { Accept: "text/event-stream", "X-Requested-With": "golden", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, credentials: isNative ? "omit" : "same-origin", signal: controller.signal });
        if (r.status === 401) { onState?.("unauth"); return; }
        if (!r.ok || !r.body) throw new Error("stream");
        onState?.("open"); retry = 1500;
        const reader = r.body.getReader(), dec = new TextDecoder(); let buf = "";
        for (;;) {
          const { value, done } = await reader.read(); if (done) break;
          buf += dec.decode(value, { stream: true });
          let i; while ((i = buf.indexOf("\n\n")) >= 0) { const chunk = buf.slice(0, i); buf = buf.slice(i + 2); const line = chunk.split("\n").find(l => l.startsWith("data:")); if (line) { try { onEvent(JSON.parse(line.slice(5))); } catch {} } }
        }
      } catch {}
      if (stop) return;
      onState?.("closed"); await new Promise(res => setTimeout(res, retry)); retry = Math.min(15000, retry * 1.6);
    }
  })();
  return () => { stop = true; controller?.abort(); };
}
export const waLink = (phone, text) => { const d = String(phone || "").replace(/\D/g, ""); const n = d.startsWith("0") ? "20" + d.slice(1) : d; return n ? `https://wa.me/${n}?text=${encodeURIComponent(text || "")}` : null; };

/** حقل نموذج: label + عنصر + رسالة خطأ */
export function field(label, input, { hint, wide } = {}) { return h("label", { class: `field ${wide ? "wide" : ""}` }, h("span", { class: "field-label" }, label), input, hint && h("small", null, hint)); }
export const empty = (title, text) => h("div", { class: "empty" }, icon("box", 34), h("b", null, title), text && h("span", null, text));
export const skeleton = () => h("div", { class: "skeleton-wrap" }, h("div", { class: "skeleton" }), h("div", { class: "skeleton" }), h("div", { class: "skeleton" }));

/* ───── أدوات مشتركة للصفحات الجديدة ───── */
export const hasPerm = (u, k) => u?.role === "admin" || (u?.permissions || []).includes(k);
export const fmtMoney = n => Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
export const thisMonth = () => new Date().toISOString().slice(0, 7);
export const dataTable = (heads, rows) => h("div", { class: "table-wrap" }, h("table", { class: "tbl" }, h("thead", null, h("tr", null, heads.map(t => h("th", null, t)))), h("tbody", null, rows)));
export const statTile = (label, value, ico, tone, isMoney) => h("div", { class: "stat" }, h("div", { class: `ico ${tone || "gold"}` }, icon(ico, 22)), h("div", null, h("span", null, label), h("strong", { class: "num" }, isMoney ? fmtMoney(value) : fmtNum(value))));
/** تبويبات: defs = [{ id, label, render(box) }] */
export function tabs(defs, initial) {
  const box = h("div", { class: "tab-body" });
  const bar = h("div", { class: "chips tabs-bar" }, defs.map(d => h("button", { class: "chip", "data-id": d.id, onClick: () => open(d.id) }, d.label)));
  async function open(id) {
    const d = defs.find(x => x.id === id) || defs[0];
    bar.querySelectorAll(".chip").forEach(c => c.classList.toggle("on", c.dataset.id === d.id));
    box.replaceChildren(skeleton());
    try { await d.render(box); } catch (e) { box.replaceChildren(h("div", { class: "form-error" }, e.message)); }
  }
  open(initial || defs[0].id);
  return h("div", null, bar, box);
}
export const monthField = (value, onChange) => { const i = h("input", { type: "month", value, "aria-label": "الشهر" }); i.addEventListener("change", () => i.value && onChange(i.value)); return i; };
export const pageHead = (eyebrow, title, sub, actions) => h("div", { class: "page-head" }, h("div", null, h("span", { class: "eyebrow" }, eyebrow), h("h2", null, title), sub && h("p", null, sub)), actions && h("div", { class: "actions" }, actions));
const blobToB64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1] || ""); r.onerror = rej; r.readAsDataURL(blob); });
/** حفظ ملف: على أندرويد (Capacitor) يُكتب في الذاكرة المؤقتة ثم تُفتح شاشة المشاركة/الحفظ؛ وفي المتصفح وElectron رابط تنزيل عادي */
export async function saveBlob(blob, name = "file") {
  const cap = window.Capacitor;
  if (cap?.isNativePlatform?.() && cap.registerPlugin) {
    const FS = cap.registerPlugin("Filesystem"), Share = cap.registerPlugin("Share"), safe = String(name).replace(/[\\/:*?"<>|]/g, "_");
    let data; try { data = await blobToB64(blob); } catch { toast("تعذر قراءة الملف", "err"); return false; }
    // 0) الجسر الأصلي: حفظ حقيقي في التنزيلات/Golden ثم فتح الملف
    const mime = mimeFor(safe, blob.type), saved = await saveToDownloads(safe, mime, data);
    if (saved?.uri) { toast(`تم الحفظ في التنزيلات ▸ Golden ▸ ${safe}`); if (!/^video\//.test(mime)) openSaved(saved.uri, mime); return true; }
    let uri = null, where = "";
    // 1) حفظ دائم في مجلد المستندات/Golden (يظهر في تطبيق الملفات)
    try { try { await FS.requestPermissions(); } catch {} const r = await FS.writeFile({ path: `Golden/${safe}`, data, directory: "DOCUMENTS", recursive: true }); uri = r.uri; where = "Documents/Golden"; }
    catch {
      // 2) تخزين مؤقت ثم قائمة المشاركة (حفظ في الملفات/واتساب/درايف)
      try { const r = await FS.writeFile({ path: `golden/${Date.now()}-${safe}`, data, directory: "CACHE", recursive: true }); uri = r.uri; } catch (e) { toast("تعذر حفظ الملف على الجهاز: " + (e?.message || ""), "err"); return false; }
    }
    if (where) toast(`تم حفظ الملف في ${where}`);
    try { try { await Share.share({ title: safe, files: [uri], dialogTitle: where ? "فتح أو مشاركة الملف" : "حفظ أو مشاركة الملف" }); } catch (e1) { if (/cancel/i.test(String(e1?.message || e1))) throw e1; await Share.share({ title: safe, url: uri, dialogTitle: "حفظ أو مشاركة الملف" }); } } catch (e) { if (!where && !/cancel/i.test(String(e?.message || e))) toast("تعذر فتح قائمة المشاركة", "err"); }
    return true;
  }
  const url = URL.createObjectURL(blob), a = h("a", { href: url, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
  return true;
}
/** تنزيل من الخادم بتوثيق التطبيق (Bearer أو الكوكيز) ثم حفظه */
export async function downloadApi(path, name, { method = "GET", body } = {}) {
  const token = getToken();
  let r; try { r = await fetch(apiUrl(path), { method, headers: { "X-Requested-With": "golden", ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined, credentials: isNative ? "omit" : "same-origin" }); } catch { throw new Error("تعذر الاتصال بالخادم. تحقق من الإنترنت."); }
  if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d.message || "تعذر تنزيل الملف"); }
  return saveBlob(await r.blob(), name);
}
export function toCsvDownload(name, rows) {
  const cell = v => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
  return saveBlob(new Blob(["\ufeff" + rows.map(r => r.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }), name);
}

/** عارض صور وفيديو داخل الصفحة (يعمل مع التطبيقات بلا فتح صفحات خارجية). items: [{url,mime,name,caption}] */
export function openViewer(items, start = 0) {
  const list = items.filter(Boolean); if (!list.length) return;
  let idx = Math.min(Math.max(0, start), list.length - 1);
  const stage = h("div", { class: "lb-stage" }), cap = h("div", { class: "lb-cap" }), count = h("small", { class: "lb-count" });
  const prev = h("button", { class: "lb-nav prev", type: "button", "aria-label": "السابق", onClick: () => go(-1) }, icon("back", 26)), next = h("button", { class: "lb-nav next", type: "button", "aria-label": "التالي", onClick: () => go(1) }, icon("back", 26));
  const box = h("div", { class: "chat-lightbox", role: "dialog", "aria-modal": "true", "aria-label": "عارض الوسائط" },
    h("div", { class: "lb-top" }, h("button", { class: "lb-btn", type: "button", "aria-label": "إغلاق", onClick: close }, icon("x", 22)), count, h("span", { class: "grow" }), h("button", { class: "lb-btn", type: "button", "aria-label": "تنزيل", onClick: async () => { const m = list[idx]; try { const sep = m.url.includes("?") ? "&" : "?"; await downloadApi(`${m.url}${sep}download=1`, m.name || "media"); } catch (e) { toast(e.message, "err"); } } }, icon("download", 20))),
    prev, stage, next, cap);
  function show() {
    const m = list[idx], vid = /^video\//.test(m.mime || "");
    stage.replaceChildren(vid ? h("video", { src: m.url, controls: true, autoplay: true, playsinline: true }) : h("img", { src: m.url, alt: m.name || "" }));
    cap.textContent = m.caption || m.name || ""; count.textContent = `${fmtNum(idx + 1)} / ${fmtNum(list.length)}`; prev.hidden = idx <= 0; next.hidden = idx >= list.length - 1;
  }
  const go = d => { const n = idx + d; if (n >= 0 && n < list.length) { idx = n; show(); } };
  const key = e => { if (e.key === "Escape") close(); else if (e.key === "ArrowRight") go(-1); else if (e.key === "ArrowLeft") go(1); };
  function close() { box.remove(); document.removeEventListener("keydown", key); window.removeEventListener("popstate", close); }
  box.addEventListener("click", e => { if (e.target === box || e.target === stage) close(); });
  document.addEventListener("keydown", key); window.addEventListener("popstate", close); history.pushState({ viewer: 1 }, ""); document.body.append(box); show();
}
/** شبكة مصغرات تفتح العارض الداخلي بدل صفحة جديدة */
export const fileGrid = files => h("div", { class: "files" }, files.map((f, i) => h("button", { type: "button", class: "file-thumb", title: f.name, onClick: () => openViewer(files, i) }, /^image\//.test(f.mime) ? h("img", { src: f.url, alt: f.name, loading: "lazy" }) : h("div", { class: "vid" }, "فيديو"))));

/* replaceChildren يقبل مصفوفات متداخلة وقيمًا فارغة (كما تفعل h) */
const _rc = Element.prototype.replaceChildren;
Element.prototype.replaceChildren = function (...kids) { return _rc.apply(this, kids.flat(Infinity).filter(k => k != null && k !== false).map(k => (k.nodeType ? k : document.createTextNode(String(k))))); };
