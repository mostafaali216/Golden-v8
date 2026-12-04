/* Golden Console — واجهة سطح المكتب (غلاف مستقل عن الموقع).
   تعيد استخدام وحدات الصفحات نفسها (نفس الـ API ونفس الصلاحيات) داخل غلاف مختلف تمامًا. */
import { h, icon, api, toast, field, hasPerm, isNative, getServer, setServer, fmtNum } from "./ui.js";
import { orderNo } from "./orderno.js";
import { kk } from "./dk.js";
import { dashboard } from "./pages/dashboard.js";
import { orders, openOrder } from "./pages/orders.js";
import { followup } from "./pages/followup.js";
import { team } from "./pages/team.js";
import { settings } from "./pages/settings.js";
import { techHome } from "./pages/tech.js";
import { archive } from "./pages/archive.js";
import { warehouse } from "./pages/warehouse.js";
import { finance } from "./pages/finance.js";
import { complaints } from "./pages/complaints.js";
import { reports } from "./pages/reports.js";
import { performance as performancePage } from "./pages/performance.js";
import { kbPage } from "./pages/kb.js";
import { leavesPage } from "./pages/hr.js";
import { customersPage, schedulePage, recyclePage } from "./pages/ops.js";
import { fieldPage, announcementsPage, startLocationBeat } from "./pages/field.js";
import { analyticsPage, expensesPage, stockPage } from "./pages/finance2.js";
import { auditPage, backupPage } from "./pages/admin2.js";
import { docsPage } from "./pages/docs.js";
import { chat, startChatRealtime, stopChatRealtime, refreshUnread } from "./pages/chat.js";
import { avatar, editProfilePhoto } from "./pages/profile.js";
import { loginWithOtp } from "./twofa.js";
import { initPickers } from "./pickers.js";
initPickers();
import { initPush, checkUpdate } from "./native.js";
import { bellButton, startNotifications } from "./notify.js";

const app = document.getElementById("app");
const D = window.goldenDesktop || null;
let user = null, appVersion = "2.0.0", unread = 0, streamState = "closed", cleanups = [];
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
const cleanup = () => { cleanups.forEach(f => { try { f(); } catch {} }); cleanups = []; };
const on = (t, ev, fn, o) => { t.addEventListener(ev, fn, o); cleanups.push(() => t.removeEventListener(ev, fn, o)); };

/* ───── أيقونات خاصة بالتطبيق ───── */
const SV = "http://www.w3.org/2000/svg";
const ico = (d, size = 18, sw = 1.8) => { const s = document.createElementNS(SV, "svg"); for (const [k, v] of Object.entries({ viewBox: "0 0 24 24", width: size, height: size, fill: "none", stroke: "currentColor", "stroke-width": sw, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) s.setAttribute(k, v); for (const part of d.split("|")) { const p = document.createElementNS(SV, "path"); p.setAttribute("d", part); s.append(p); } return s; };
const I = {
  sun: "M12 3v2M12 19v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M3 12h2M19 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4|M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
  moon: "M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z",
  panel: "M4 5h16v14H4zM15 5v14", search: "m21 21-4.3-4.3M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z",
  cmd: "M9 6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z", refresh: "M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5",
  wifi: "M5 12.6a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01", chevD: "m6 9 6 6 6-6", tray: "M4 13l3-8h10l3 8v6H4zM4 13h5l1 2h4l1-2h5",
};
const brandMark = (cls = "") => h("img", { class: `dk-mark ${cls}`, src: "/logo.webp", alt: "Golden" });

/* ───── الثيم ───── */
const theme = () => document.documentElement.dataset.theme === "dark" ? "dark" : "light";
function setTheme(t) { document.documentElement.dataset.theme = t; store.set("golden_theme", t); D?.setTheme?.(t); document.querySelectorAll("[data-theme-toggle]").forEach(b => { b.replaceChildren(ico(t === "dark" ? I.sun : I.moon, 17)); b.title = t === "dark" ? "الوضع الفاتح (Ctrl+Shift+D)" : "الوضع الداكن (Ctrl+Shift+D)"; }); }
const toggleTheme = () => setTheme(theme() === "dark" ? "light" : "dark");
const themeBtn = () => h("button", { class: "dk-tbtn", type: "button", "data-theme-toggle": "", title: "تبديل الثيم", onClick: toggleTheme }, ico(theme() === "dark" ? I.sun : I.moon, 17));

/* ───── شاشات الدخول (تقسيم: لوحة هوية + نموذج) ───── */
function authFrame(...formKids) {
  const features = [["chat", "محادثات الفريق لحظية"], ["orders", "توزيع الزيارات والمتابعة"], ["store", "المخازن والعهدة والحسابات"]];
  return h("div", { class: "dk-login" },
    h("div", { class: "dk-titlebar dk-titlebar-slim" }, h("span", { class: "dk-grow" }), themeBtn()),
    h("section", { class: "dk-hero" }, h("div", { class: "dk-hero-grid" }),
      h("div", { class: "dk-hero-body" }, h("img", { class: "dk-hero-logo", src: "/logo.webp", alt: "Golden" }), h("span", { class: "dk-hero-eyebrow" }, "Golden Console"), h("h1", null, "مركز الصيانة", h("br"), h("em", null, "من مكتبك مباشرة")),
        h("p", null, "تطبيق سطح المكتب المخصص لفريق الإدارة والمتابعة — أسرع، بوضع داكن، واختصارات لوحة المفاتيح."),
        h("ul", null, features.map(([i, t]) => h("li", null, h("span", null, icon(i, 16)), t)))),
      h("small", { class: "dk-hero-foot" }, `الإصدار ${appVersion}`)),
    h("section", { class: "dk-formside" }, h("div", { class: "dk-formcard" }, ...formKids)));
}

function loginScreen() {
  cleanup();
  const err = h("div", { class: "form-error", hidden: true });
  const u = h("input", { id: "u", autocomplete: "username", autofocus: true, placeholder: "اسم المستخدم" });
  const p = h("input", { id: "p", type: "password", autocomplete: "current-password", placeholder: "كلمة المرور" });
  const r = h("input", { type: "checkbox", checked: true });
  const srv = h("input", { id: "srv", inputmode: "url", dir: "ltr", autocapitalize: "off", spellcheck: "false", placeholder: "https://example.com", value: getServer() });
  const ping = h("span", { class: "dk-ping", "data-state": "idle" }, "لم يُختبر بعد");
  let pt = 0;
  const check = () => {
    clearTimeout(pt); const v = srv.value.trim().replace(/\/+$/, "");
    if (!/^https?:\/\/[^\s/]+/i.test(v)) { ping.dataset.state = "idle"; ping.textContent = v ? "اكتب العنوان كاملًا (https://…)" : "أدخل عنوان الموقع مرة واحدة"; return; }
    ping.dataset.state = "busy"; ping.textContent = "جارٍ الاختبار…";
    pt = setTimeout(async () => {
      const t0 = performance.now();
      try { const c = new AbortController(), to = setTimeout(() => c.abort(), 6000); const res = await fetch(v + "/api/auth/me", { headers: { "X-Requested-With": "golden" }, credentials: "omit", signal: c.signal }); clearTimeout(to); if (!res.ok && res.status >= 500) throw 0; ping.dataset.state = "ok"; ping.textContent = `متصل بالخادم · ${Math.round(performance.now() - t0)}ms`; }
      catch { ping.dataset.state = "bad"; ping.textContent = "تعذر الوصول للخادم — راجع العنوان أو الإنترنت"; }
    }, 450);
  };
  srv.addEventListener("input", check); if (srv.value) check(); else check();
  const btn = h("button", { class: "btn gold lg block", type: "submit" }, icon("lock"), "تسجيل الدخول");
  const form = h("form", { class: "dk-form", onSubmit: async e => {
    e.preventDefault(); err.hidden = true; btn.disabled = true;
    try {
      const v = srv.value.trim(); if (!/^https?:\/\/[^\s/]+/i.test(v)) throw new Error("اكتب عنوان الخادم كاملًا مثل https://example.com"); setServer(v);
      user = (await loginWithOtp(api, { username: u.value, password: p.value, remember: r.checked, client: "app" })); start();
    } catch (ex) { err.textContent = ex.message; err.hidden = false; btn.disabled = false; p.value = ""; p.focus(); }
  } }, err,
  h("div", { class: "dk-field-srv" }, field("عنوان الخادم", srv, { hint: "نفس عنوان الموقع — يُحفظ على هذا الجهاز" }), ping),
  field("اسم المستخدم", u), field("كلمة المرور", p), h("label", { class: "check" }, r, "ابقني مسجلًا على هذا الجهاز"), btn);
  app.replaceChildren(authFrame(h("span", { class: "eyebrow" }, "مرحبًا بعودتك"), h("h2", null, "تسجيل الدخول"), h("p", { class: "sub" }, "ادخل بحسابك الحالي — نفس الصلاحيات ونفس البيانات."), form));
  setTimeout(() => (srv.value ? u : srv).focus(), 50);
}

function changePasswordScreen() {
  cleanup();
  const err = h("div", { class: "form-error", hidden: true });
  const c = h("input", { type: "password", autocomplete: "current-password" }), n = h("input", { type: "password", autocomplete: "new-password" }), n2 = h("input", { type: "password", autocomplete: "new-password" });
  const form = h("form", { class: "dk-form", onSubmit: async e => {
    e.preventDefault(); err.hidden = true;
    if (n.value !== n2.value) { err.textContent = "كلمتا المرور غير متطابقتين"; err.hidden = false; return; }
    try { await api("POST", "/api/auth/change-password", { currentPassword: c.value, newPassword: n.value }); toast("تم تغيير كلمة المرور"); user = (await api("GET", "/api/auth/me")).user; start(); }
    catch (ex) { err.textContent = ex.message; err.hidden = false; }
  } }, err, field("كلمة المرور الحالية (المؤقتة)", c), field("كلمة المرور الجديدة", n, { hint: "12 حرفًا على الأقل، بحروف وأرقام" }), field("تأكيد كلمة المرور الجديدة", n2), h("button", { class: "btn gold lg block" }, "حفظ ومتابعة"));
  app.replaceChildren(authFrame(h("span", { class: "eyebrow" }, "خطوة أمان"), h("h2", null, "تأمين حسابك"), h("p", { class: "sub" }, "هذه كلمة مرور مؤقتة. اختر كلمة جديدة لا يعرفها غيرك."), form));
}

/* ───── الأقسام ───── */
const NAV = [
  { id: "dashboard", group: "التشغيل", label: "لوحة الإحصائيات", icon: "dashboard", perm: "dashboard", view: dashboard },
  { id: "orders", group: "التشغيل", label: "البلاغات والتوزيع", icon: "orders", perm: "orders_view", view: orders },
  { id: "followup", group: "التشغيل", label: "المتابعة والاعتماد", icon: "followup", perm: "followup", view: followup },
  { id: "archive", group: "التشغيل", label: "أرشيف الزيارات", icon: "archive", perm: "archive", view: archive },
  { id: "complaints", group: "التواصل", label: "الشكاوى", icon: "complaint", perm: "complaints", view: complaints },
  { id: "customers", group: "التشغيل", label: "العملاء", icon: "team", perm: "orders_view", view: customersPage },
  { id: "schedule", group: "التشغيل", label: "الجدول الأسبوعي", icon: "followup", perm: "orders_manage", view: schedulePage },
  { id: "recycle", group: "الإدارة", label: "سلة المحذوفات", icon: "archive", adminOnly: true, view: recyclePage },
  { id: "analytics", group: "المال والمخزون", label: "التحليلات والربحية", icon: "chart", perm: "finance_view", view: analyticsPage },
  { id: "texp", group: "المال والمخزون", label: "مصروفات الفنيين", icon: "finance", perm: "finance_view", view: expensesPage },
  { id: "stock", group: "المال والمخزون", label: "النواقص والجرد", icon: "store", perm: "warehouse_view", view: stockPage },
  { id: "field", group: "التشغيل", label: "الفريق الميداني", icon: "team", perm: "orders_manage", view: fieldPage },
  { id: "ann", group: "التواصل", label: "الإعلانات", icon: "bell", always: true, view: announcementsPage },
  { id: "audit", group: "الإدارة", label: "سجل التدقيق", icon: "lock", adminOnly: true, view: auditPage },
  { id: "backup", group: "الإدارة", label: "النسخ والتقارير", icon: "archive", adminOnly: true, view: backupPage },
  { id: "kb", group: "الإدارة", label: "مكتبة الأعطال والضمان", icon: "settings", perm: "kb_manage", view: kbPage },
  { id: "leaves", group: "الإدارة", label: "الإجازات والمأموريات", icon: "team", always: true, view: leavesPage },
  { id: "chat", group: "التواصل", label: "محادثات الفريق", icon: "chat", always: true, view: chat },
  { id: "warehouse", group: "المال والمخزون", label: "المخازن والعهدة", icon: "store", perm: "warehouse_view", view: warehouse },
  { id: "finance", group: "المال والمخزون", label: "الحسابات والمرتبات", icon: "finance", perm: "finance_view", view: finance },
  { id: "docs", group: "المال والمخزون", label: "المستندات والتحصيل", icon: "finance", perm: "finance_view", view: docsPage },
  { id: "reports", group: "الإدارة", label: "تقارير الفنيين", icon: "chart", perm: "reports", view: reports },
  { id: "performance", group: "الإدارة", label: "الأداء والنشاط", icon: "chart", perm: "reports", view: performancePage },
  { id: "team", group: "الإدارة", label: "المستخدمون والرواتب", icon: "team", adminOnly: true, salaryManagerOnly: true, view: team },
  { id: "settings", group: "الإدارة", label: "الإعدادات والكتالوج", icon: "settings", adminOnly: true, view: settings },
];
const allowedNav = () => NAV.filter(n => n.always || (n.adminOnly ? user.role === "admin" || (n.salaryManagerOnly && hasPerm(user, "salary_manage")) : hasPerm(user, n.perm)));

async function logout() { try { await api("POST", "/api/auth/logout"); } catch {} stopChatRealtime(); D?.setBadge?.(0); user = null; unread = 0; loginScreen(); }
const host = () => { try { return new URL(getServer()).host; } catch { return getServer() || "—"; } };

/* ───── المكوّنات المشتركة بين الغلاف الإداري وغلاف الفني ───── */
function unreadBadge() { return h("span", { class: "dk-badge", "data-unread": "", hidden: !unread }, unread > 99 ? "99+" : unread); }
function userChip(items) {
  const chip = h("button", { class: "dk-user", type: "button", "aria-haspopup": "menu" }, avatar(user, "avatar user-avatar"), h("span", { class: "dk-user-txt" }, h("b", null, user.displayName), h("small", null, user.roleLabel)), ico(I.chevD, 14));
  chip.addEventListener("click", e => { e.stopPropagation(); openMenu(chip, items()); });
  return chip;
}
function openMenu(anchor, rows) {
  document.querySelectorAll(".dk-menu").forEach(n => n.remove());
  const menu = h("div", { class: "dk-menu", role: "menu" }, rows.map(r => r === "-" ? h("hr") : h("button", { type: "button", role: "menuitem", class: r.cls || "", onClick: () => { menu.remove(); r.run(); } }, r.icon, h("span", null, r.label), r.hint && h("kbd", null, r.hint), r.check != null && h("i", { class: `dk-check ${r.check ? "on" : ""}` }))));
  document.body.append(menu);
  const b = anchor.getBoundingClientRect(); const w = menu.offsetWidth;
  menu.style.top = `${b.bottom + 6}px`; menu.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, b.left))}px`;
  const away = e => { if (!menu.contains(e.target)) { menu.remove(); document.removeEventListener("pointerdown", away, true); } };
  setTimeout(() => document.addEventListener("pointerdown", away, true), 0);
}
function userMenuItems(extra = []) {
  return () => [...extra, { icon: icon("camera", 16), label: "تغيير الصورة الشخصية", run: () => editProfilePhoto(user, refreshAvatar) },
    { icon: ico(theme() === "dark" ? I.sun : I.moon, 16), label: theme() === "dark" ? "الوضع الفاتح" : "الوضع الداكن", hint: "Ctrl+⇧+D", run: toggleTheme },
    ...(D ? [{ icon: ico(I.tray, 16), label: "إخفاء في الشريط عند الإغلاق", check: store.get("golden_tray") === "1", run: () => { const v = store.get("golden_tray") === "1" ? "0" : "1"; store.set("golden_tray", v); D.setSetting?.("closeToTray", v === "1"); toast(v === "1" ? "سيستمر Golden بالعمل في شريط المهام عند إغلاق النافذة" : "سيُغلق التطبيق عند إغلاق النافذة"); } }] : []),
    "-", { icon: icon("logout", 16), label: "تسجيل الخروج", cls: "danger", run: logout }];
}
function refreshAvatar(updated) { user = updated; document.querySelectorAll(".user-avatar").forEach(old => { const cls = old.className.replace(/\bavatar-photo\b/g, "").trim(); old.replaceWith(avatar(user, cls)); }); }

function titlebar({ crumb, onPalette, chatBtn, extra }) {
  return h("header", { class: "dk-titlebar" },
    h("div", { class: "dk-tb-brand" }, brandMark(), h("b", null, "Golden"), h("small", null, "Console")),
    h("span", { class: "dk-tb-sep" }), crumb,
    h("button", { class: "dk-palette-trigger", type: "button", onClick: onPalette, title: "Ctrl+K" }, ico(I.search, 15), h("span", null, "ابحث أو اكتب أمرًا…"), h("kbd", null, "Ctrl K")),
    h("span", { class: "dk-grow" }), extra, bellButton("dk-tbtn"), chatBtn, themeBtn(), h("span", { class: "dk-tb-sep" }), userChip(userMenuItems()));
}
function statusbar() {
  const conn = h("span", { class: "dk-st-item dk-conn", "data-state": "ok" }, h("i"), h("span", null, "متصل"), h("small", null, host()));
  const clock = h("span", { class: "dk-st-item dk-clock" });
  const tickClock = () => { clock.textContent = new Date().toLocaleString("ar-EG-u-nu-latn", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); }; tickClock(); const ci = setInterval(tickClock, 20000); cleanups.push(() => clearInterval(ci));
  const rt = h("span", { class: "dk-st-item dk-rt", "data-state": "closed" }, h("i"), "المحادثات");
  const syncRt = () => { rt.dataset.state = streamState === "open" ? "ok" : streamState === "unauth" ? "bad" : "closed"; rt.lastChild.textContent = streamState === "open" ? "المحادثات لحظيًا" : "المحادثات: إعادة اتصال"; };
  const onStream = e => { streamState = e.detail; syncRt(); }; on(window, "golden:chat-stream", onStream); syncRt();
  const measure = async () => { const t0 = performance.now(); try { await api("GET", "/api/auth/me"); conn.dataset.state = "ok"; conn.querySelector("span").textContent = `متصل · ${Math.round(performance.now() - t0)}ms`; } catch { conn.dataset.state = "bad"; conn.querySelector("span").textContent = "غير متصل"; } };
  measure(); const mi = setInterval(measure, 30000); cleanups.push(() => clearInterval(mi));
  return h("footer", { class: "dk-statusbar" }, conn, rt, h("span", { class: "dk-grow" }), h("span", { class: "dk-st-item" }, user.roleLabel), h("span", { class: "dk-st-item", "data-unread-text": "" }, unread ? `${unread} رسائل غير مقروءة` : "لا رسائل جديدة"), clock, h("span", { class: "dk-st-item dim" }, `v${appVersion}`));
}
function syncUnreadUI() {
  document.querySelectorAll("[data-unread]").forEach(el => { el.textContent = unread > 99 ? "99+" : unread; el.hidden = !unread; });
  document.querySelectorAll("#cnt-chat").forEach(el => { el.textContent = unread > 99 ? "99+" : unread; el.hidden = !unread; });
  const t = document.querySelector("[data-unread-text]"); if (t) t.textContent = unread ? `${unread} رسائل غير مقروءة` : "لا رسائل جديدة";
  D?.setBadge?.(unread);
}
/* إشعارات نظام التشغيل عند وصول رسالة والنافذة غير نشطة */
function wireNotifications() {
  on(window, "golden:chat-unread", e => { unread = Number(e.detail) || 0; syncUnreadUI(); });
  on(window, "golden:chat", e => {
    const ev = e.detail; if (ev?.type !== "message" || Number(ev.senderId) === Number(user.id)) return;
    if (document.hasFocus() && document.visibilityState === "visible") return;
    D?.flash?.();
    if ("Notification" in window && Notification.permission !== "denied") {
      const fire = () => { try { const n = new Notification(ev.senderName || "رسالة جديدة", { body: ev.preview || "", icon: "/icons/icon-192.png", tag: `chat-${ev.conversationId}`, silent: true }); n.onclick = () => { D?.showWindow?.(); window.focus(); location.hash = "#/chat"; n.close(); }; } catch {} };
      Notification.permission === "granted" ? fire() : Notification.requestPermission().then(p => p === "granted" && fire()).catch(() => {});
    }
  });
}

/* ───── لوحة الأوامر Ctrl+K ───── */
function openPalette(items, actions) {
  if (document.querySelector(".dk-pal")) return;
  const input = h("input", { class: "dk-pal-input", placeholder: "اكتب اسم قسم، أو أمرًا، أو ابحث عن عميل/رقم بلاغ…", autocomplete: "off", spellcheck: "false" });
  const list = h("div", { class: "dk-pal-list", role: "listbox" });
  let rows = [], sel = 0, orderRows = [], timer = 0, seq = 0;
  const close = () => { overlay.remove(); document.removeEventListener("keydown", key, true); };
  const run = r => { close(); setTimeout(r.run, 0); };
  const norm = s => String(s).toLowerCase();
  function build() {
    const q = norm(input.value.trim());
    const match = r => !q || norm(r.label + " " + (r.keywords || "")).includes(q);
    rows = [{ title: "الانتقال إلى", items: items.map(n => ({ label: n.label, icon: icon(n.icon, 17), hint: n.hintKey, run: () => { location.hash = `#/${n.id}`; } })).filter(match) },
      { title: "أوامر", items: actions.filter(match) },
      { title: "نتائج البلاغات", items: orderRows }].filter(g => g.items.length);
    const flat = rows.flatMap(g => g.items); sel = Math.min(sel, Math.max(0, flat.length - 1));
    list.replaceChildren(...(flat.length ? rows.flatMap(g => [h("div", { class: "dk-pal-group" }, g.title), ...g.items.map(r => { const i = flat.indexOf(r); return h("button", { type: "button", role: "option", class: `dk-pal-row ${i === sel ? "on" : ""}`, "data-i": i, onMouseenter: () => { sel = i; paint(); }, onClick: () => run(r) }, h("span", { class: "dk-pal-ico" }, r.icon), h("span", { class: "dk-pal-label" }, r.label, r.sub && h("small", null, r.sub)), r.hint && h("kbd", null, r.hint)); })]) : [h("div", { class: "dk-pal-empty" }, "لا نتائج مطابقة")]));
  }
  const paint = () => list.querySelectorAll(".dk-pal-row").forEach(el => { const on = Number(el.dataset.i) === sel; el.classList.toggle("on", on); if (on) el.scrollIntoView({ block: "nearest" }); });
  const flat = () => rows.flatMap(g => g.items);
  function key(e) {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); sel = (sel + 1) % Math.max(1, flat().length); paint(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); sel = (sel - 1 + flat().length) % Math.max(1, flat().length); paint(); }
    else if (e.key === "Enter") { e.preventDefault(); const r = flat()[sel]; if (r) run(r); }
  }
  input.addEventListener("input", () => {
    sel = 0; build(); clearTimeout(timer); const q = input.value.trim();
    if (q.length < 2 || !hasPerm(user, "orders_view")) { orderRows = []; return; }
    const my = ++seq;
    timer = setTimeout(async () => { try { const r = await api("GET", `/api/orders?search=${encodeURIComponent(q)}&limit=6`); if (my !== seq) return; orderRows = r.items.map(o => ({ label: `#${orderNo(o)} · ${o.customerName}`, sub: [o.phone1, o.address].filter(Boolean).join(" · "), icon: icon("orders", 17), run: () => { location.hash = "#/orders"; setTimeout(() => openOrder(o.id, user, () => window.dispatchEvent(new HashChangeEvent("hashchange"))), 250); } })); build(); } catch {} }, 220);
  });
  const overlay = h("div", { class: "dk-pal-overlay", onMousedown: e => { if (e.target === overlay) close(); } }, h("div", { class: "dk-pal", role: "dialog", "aria-modal": "true", "aria-label": "لوحة الأوامر" }, h("div", { class: "dk-pal-head" }, ico(I.search, 18), input, h("kbd", null, "Esc")), list, h("div", { class: "dk-pal-foot" }, h("span", null, h("kbd", null, "↑↓"), " تنقّل"), h("span", null, h("kbd", null, "Enter"), " فتح"), h("span", null, h("kbd", null, "Esc"), " إغلاق"))));
  document.body.append(overlay); document.addEventListener("keydown", key, true); build(); input.focus();
}

/* ───── غلاف الإدارة ───── */
function staffShell() {
  cleanup();
  const items = allowedNav();
  if (!items.length) { app.replaceChildren(authFrame(h("h2", null, "لا توجد صلاحيات"), h("p", { class: "sub" }, "حسابك نشط لكن لم يُمنح أي صلاحية بعد. تواصل مع مدير النظام."), h("button", { class: "btn block", onClick: logout }, "تسجيل الخروج"))); return; }
  items.forEach((n, i) => { n.hintKey = i < 9 ? `Ctrl ${i + 1}` : ""; });
  const content = h("main", { class: "dk-content", id: "content" }), crumb = h("div", { class: "dk-crumb" }, h("span", { class: "dk-crumb-group" }), h("i", null, "/"), h("b", null, ""));
  const collapseBtn = h("button", { class: "dk-collapse", type: "button", title: "طيّ/توسيع القائمة (Ctrl+B)", onClick: toggleSide }, ico(I.panel, 17), h("span", null, "طيّ القائمة"));
  function toggleSide() { const c = document.documentElement.classList.toggle("side-collapsed"); store.set("golden_side", c ? "1" : "0"); }
  const groups = [...new Set(items.map(n => n.group))];
  const links = items.map(n => h("a", { href: `#/${n.id}`, "data-id": n.id, title: `${n.label}${n.hintKey ? " — " + n.hintKey : ""}` }, icon(n.icon, 19), h("span", { class: "dk-nav-label" }, n.label), h("span", { class: "count", id: n.id === "chat" ? "cnt-chat" : `cnt-${n.id}`, hidden: true }), n.hintKey && h("kbd", null, n.hintKey.replace("Ctrl ", "⌃"))));
  const side = h("aside", { class: "dk-side" }, h("nav", { class: "dk-nav" }, groups.map(g => h("div", { class: "dk-nav-group" }, h("div", { class: "dk-nav-title" }, g), links.filter(a => items.find(n => n.id === a.dataset.id).group === g)))), collapseBtn);
  const chatBtn = items.some(n => n.id === "chat") ? h("a", { class: "dk-tbtn dk-chatbtn", href: "#/chat", title: "محادثات الفريق" }, icon("chat", 17), unreadBadge()) : null;
  const actions = [
    { label: "تبديل الثيم (فاتح/داكن)", keywords: "theme dark light مظهر", icon: ico(I.sun, 17), hint: "Ctrl ⇧ D", run: toggleTheme },
    { label: "طيّ/توسيع القائمة الجانبية", keywords: "sidebar", icon: ico(I.panel, 17), hint: "Ctrl B", run: toggleSide },
    { label: "تحديث القسم الحالي", keywords: "refresh reload", icon: ico(I.refresh, 17), hint: "F5", run: () => route() },
    { label: "تغيير الصورة الشخصية", keywords: "profile avatar", icon: icon("camera", 17), run: () => editProfilePhoto(user, refreshAvatar) },
    { label: "تسجيل الخروج", keywords: "logout signout", icon: icon("logout", 17), run: logout }];
  const palette = () => openPalette(items, actions);
  app.replaceChildren(h("div", { class: "dk-root" }, titlebar({ crumb, onPalette: palette, chatBtn }), h("div", { class: "dk-body" }, side, content), statusbar()));
  syncUnreadUI();
  let routeToken = 0;
  async function route() {
    const token = ++routeToken; document.querySelectorAll(".dk-menu").forEach(n => n.remove());
    const id = (location.hash.match(/^#\/(\w+)/) || [])[1]; const n = items.find(x => x.id === id) || items[0];
    const params = Object.fromEntries(new URLSearchParams((location.hash.split("?")[1] || "")));
    if (!id || n.id !== id) { location.replace(`#/${n.id}`); return; }
    links.forEach(a => a.classList.toggle("active", a.dataset.id === n.id)); crumb.querySelector("b").textContent = n.label; crumb.querySelector(".dk-crumb-group").textContent = n.group; document.title = `${n.label} · Golden Console`;
    content.classList.toggle("is-chat", n.id === "chat"); content.scrollTop = 0;
    const pane = h("div", { class: "route-pane" }, h("div", { class: "page" }, h("div", { class: "boot" }, h("span", { class: "spinner" }))));
    content.replaceChildren(pane);
    try { await n.view(pane, user, params); } catch (e) { if (token !== routeToken) return; pane.replaceChildren(h("div", { class: "page" }, h("div", { class: "form-error" }, e.message))); }
  }
  window.onhashchange = route; route();
  const badges = async () => { try { const d = await api("GET", "/api/dashboard"); const set = (id, n) => { const el = document.getElementById(`cnt-${id}`); if (el) { el.textContent = n; el.hidden = !n; } }; set("followup", d.counts?.pendingFollowup); set("orders", d.unassigned); set("complaints", d.openComplaints); set("warehouse", d.warehouse?.openRequests); set("finance", d.pendingAdvances); set("leaves", d.pendingLeaves); set("texp", d.pendingExpenses); } catch {} };
  badges(); on(window, "golden:badges", badges); const bi = setInterval(badges, 60000); cleanups.push(() => clearInterval(bi));
  wireNotifications();
  on(window, "keydown", e => {
    const k = kk(e);
    if (e.ctrlKey && !e.shiftKey && k === "k") { e.preventDefault(); palette(); }
    else if (e.ctrlKey && !e.shiftKey && k === "b") { e.preventDefault(); toggleSide(); }
    else if (e.ctrlKey && e.shiftKey && k === "d") { e.preventDefault(); toggleTheme(); }
    else if (e.key === "F5") { e.preventDefault(); route(); }
    else if (e.ctrlKey && !e.shiftKey && /^[1-9]$/.test(kk(e))) { const n = items[Number(kk(e)) - 1]; if (n) { e.preventDefault(); location.hash = `#/${n.id}`; } }
  });
  setTimeout(() => refreshUnread(), 300);
}

/* ───── غلاف الفني (واجهة مبسطة بنفس هوية التطبيق) ───── */
function techShell() {
  cleanup();
  const content = h("main", { class: "dk-content dk-tech", id: "content" });
  const chatBtn = h("button", { class: "dk-tbtn dk-chatbtn", type: "button", title: "محادثات الفريق", onClick: async () => { const m = await import("./pages/chat.js"); m.openChat(user); } }, icon("chat", 17), h("span", { class: "dk-badge", id: "cnt-chat", hidden: true }));
  const crumb = h("div", { class: "dk-crumb" }, h("span", { class: "dk-crumb-group" }, "الفني"), h("i", null, "/"), h("b", null, "مهامي"));
  const palette = () => openPalette([], [{ label: "تبديل الثيم (فاتح/داكن)", icon: ico(I.sun, 17), hint: "Ctrl ⇧ D", run: toggleTheme }, { label: "محادثات الفريق", icon: icon("chat", 17), run: () => chatBtn.click() }, { label: "تسجيل الخروج", icon: icon("logout", 17), run: logout }]);
  app.replaceChildren(h("div", { class: "dk-root dk-root-tech" }, titlebar({ crumb, onPalette: palette, chatBtn }), h("div", { class: "dk-body" }, content), statusbar()));
  techHome(content, user); wireNotifications(); refreshUnread(); syncUnreadUI();
  on(window, "keydown", e => { const k = kk(e); if (e.ctrlKey && !e.shiftKey && k === "k") { e.preventDefault(); palette(); } else if (e.ctrlKey && e.shiftKey && k === "d") { e.preventDefault(); toggleTheme(); } });
}

/* ───── صفحة تقييم العميل ───── */
async function feedbackScreen(token) {
  const box = h("div", { class: "dk-formcard" }, h("div", { class: "boot" }, h("span", { class: "spinner" })));
  app.replaceChildren(h("div", { class: "dk-login dk-login-solo" }, h("section", { class: "dk-formside" }, box)));
  const show = (...k) => box.replaceChildren(...k);
  try {
    const i = await api("GET", `/api/public/feedback/${encodeURIComponent(token)}`);
    if (i.rated) return show(h("h2", null, "شكرًا لك"), h("p", { class: "sub" }, "تم استلام تقييمك لهذه الزيارة من قبل."));
    let rating = 0; const stars = [], comment = h("textarea", { placeholder: "اكتب ملاحظاتك (اختياري)" }), err = h("div", { class: "form-error", hidden: true }), btn = h("button", { class: "btn gold lg block", type: "submit" }, "إرسال التقييم");
    const paint = () => stars.forEach((b, n) => { b.classList.toggle("on", n < rating); b.setAttribute("aria-checked", n + 1 === rating); });
    for (let n = 1; n <= 5; n++) stars.push(h("button", { type: "button", class: "star", role: "radio", "aria-label": `${n} من 5`, onClick: () => { rating = n; paint(); } }, "★"));
    show(h("span", { class: "eyebrow" }, "رأيك يهمنا"), h("h2", null, `أهلاً ${i.customerName}`), h("p", { class: "sub" }, `كيف كانت زيارة الفني ${i.technicianName}؟`),
      h("form", { class: "dk-form", onSubmit: async e => { e.preventDefault(); err.hidden = true; if (!rating) { err.textContent = "اختر عدد النجوم أولاً"; err.hidden = false; return; } btn.disabled = true; try { await api("POST", `/api/public/feedback/${encodeURIComponent(token)}`, { rating, comment: comment.value }); show(h("h2", null, "شكرًا لتقييمك"), h("p", { class: "sub" }, "وصلتنا ملاحظاتك.")); } catch (x) { err.textContent = x.message; err.hidden = false; btn.disabled = false; } } }, err, h("div", { class: "stars", role: "radiogroup" }, stars), field("ملاحظاتك", comment), btn));
  } catch (e) { show(h("h2", null, "الرابط غير صالح"), h("p", { class: "sub" }, e.message)); }
}

function start() {
  window.onhashchange = null;
  if (!user) return loginScreen();
  if (user.mustChangePassword) return changePasswordScreen();
  startChatRealtime(user);
  checkUpdate();
  user.role === "technician" ? techShell() : staffShell();
  startNotifications(user);
  if (D?.setServer) { D.setServer(getServer() || ""); if (!window.__updHooked) { window.__updHooked = true; D.onUpdate?.(v => { if (v.state === "downloading") toast(`جاري تنزيل تحديث Golden ${v.version || ""}…`); if (v.state === "ready" && window.confirm(`تحديث جديد (${v.version}) جاهز. إعادة تشغيل Golden الآن لتثبيته؟`)) D.installUpdate(); }); } }
}
window.addEventListener("golden:unauth", () => { if (user) { user = null; cleanup(); toast("انتهت الجلسة، سجّل الدخول من جديد", "err"); loginScreen(); } });

(async () => {
  if (D?.info) { try { const i = await D.info(); appVersion = i.version || appVersion; if (i.settings) store.set("golden_tray", i.settings.closeToTray ? "1" : "0"); } catch {} }
  D?.setTheme?.(theme());
  const fb = location.hash.match(/^#\/feedback\/([\w-]+)/);
  if (fb) return feedbackScreen(fb[1]);
  if (!getServer()) return loginScreen();
  try { user = (await api("GET", "/api/auth/me")).user; } catch { user = null; }
  start();
})();
