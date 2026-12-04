import { h, icon, api, toast, field, hasPerm, isNative, getServer, setServer } from "./ui.js";
import { dashboard } from "./pages/dashboard.js";
import { orders } from "./pages/orders.js";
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
import { chat, openChat, startChatRealtime, stopChatRealtime } from "./pages/chat.js";
import { avatar, editProfilePhoto } from "./pages/profile.js";
import { loginWithOtp } from "./twofa.js";
import { initPickers } from "./pickers.js";
initPickers();
import { openGlobalSearch, bindSearchShortcut } from "./search.js";
import { checkUpdate } from "./native.js";
import { bellButton, startNotifications } from "./notify.js";

const app = document.getElementById("app");
let user = null;

const brand = () => h("div", { class: "brand" }, h("img", { class: "brand-logo", src: "/logo.webp", alt: "شعار Golden" }), h("div", null, h("strong", null, "Golden"), h("small", null, "Maintenance Center")));

/* ───── شاشة الدخول ───── */
function loginScreen() {
  const err = h("div", { class: "form-error", hidden: true });
  const u = h("input", { id: "u", autocomplete: "username", autofocus: true, placeholder: "أدخل اسم المستخدم" });
  const p = h("input", { id: "p", type: "password", autocomplete: "current-password", placeholder: "أدخل كلمة المرور" });
  const r = h("input", { type: "checkbox" });
  const server = isNative ? h("input", { id: "srv", inputmode: "url", dir: "ltr", autocapitalize: "off", placeholder: "https://example.com", value: getServer() }) : null;
  const btn = h("button", { class: "btn gold lg block", type: "submit" }, icon("lock"), "دخول آمن");
  const form = h("form", { onSubmit: async e => {
    e.preventDefault(); err.hidden = true; btn.disabled = true;
    try {
      if (server) { const v = server.value.trim(); if (!/^https?:\/\/[^\s/]+/i.test(v)) throw new Error("اكتب عنوان الخادم كاملًا مثل https://example.com"); setServer(v); }
      user = (await loginWithOtp(api, { username: u.value, password: p.value, remember: r.checked, client: isNative ? "app" : undefined })); start();
    }
    catch (ex) { err.textContent = ex.message; err.hidden = false; btn.disabled = false; p.value = ""; p.focus(); }
  } }, err, server && field("عنوان الخادم (نفس عنوان الموقع)", server, { hint: "يُدخل مرة واحدة ويُحفظ على الجهاز" }), field("اسم المستخدم", u), field("كلمة المرور", p), h("label", { class: "check" }, r, "تذكرني على هذا الجهاز"), btn);
  app.replaceChildren(h("div", { class: "auth" }, h("div", { class: "auth-card" }, brand(), h("span", { class: "eyebrow", style: "margin-top:22px" }, "مركز الصيانة الذكي"), h("h1", null, "دخول ", h("em", null, "Golden")), h("p", { class: "sub" }, "إدارة أذكى. زيارات أوضح. خدمة أفضل."), form)));
}

/* ───── تغيير كلمة المرور الإجباري ───── */
function changePasswordScreen() {
  const err = h("div", { class: "form-error", hidden: true });
  const c = h("input", { type: "password", autocomplete: "current-password" }), n = h("input", { type: "password", autocomplete: "new-password" }), n2 = h("input", { type: "password", autocomplete: "new-password" });
  const form = h("form", { onSubmit: async e => {
    e.preventDefault(); err.hidden = true;
    if (n.value !== n2.value) { err.textContent = "كلمتا المرور غير متطابقتين"; err.hidden = false; return; }
    try { await api("POST", "/api/auth/change-password", { currentPassword: c.value, newPassword: n.value }); toast("تم تغيير كلمة المرور"); user = (await api("GET", "/api/auth/me")).user; start(); }
    catch (ex) { err.textContent = ex.message; err.hidden = false; }
  } }, err, field("كلمة المرور الحالية (المؤقتة)", c), field("كلمة المرور الجديدة", n, { hint: "12 حرفًا على الأقل، بحروف وأرقام" }), field("تأكيد كلمة المرور الجديدة", n2), h("button", { class: "btn gold lg block" }, "حفظ ومتابعة"));
  app.replaceChildren(h("div", { class: "auth" }, h("div", { class: "auth-card" }, brand(), h("h1", { style: "margin-top:20px" }, "تأمين ", h("em", null, "حسابك")), h("p", { class: "sub" }, "هذه كلمة مرور مؤقتة. اختر كلمة جديدة لا يعرفها غيرك."), form)));
}

/* ───── التنقل حسب الدور ───── */
const NAV = [
  { id: "dashboard", label: "لوحة الإحصائيات", icon: "dashboard", perm: "dashboard", view: dashboard },
  { id: "orders", label: "البلاغات والتوزيع", icon: "orders", perm: "orders_view", view: orders },
  { id: "followup", label: "المتابعة والاعتماد", icon: "followup", perm: "followup", view: followup },
  { id: "archive", label: "أرشيف الزيارات", icon: "archive", perm: "archive", view: archive },
  { id: "complaints", label: "الشكاوى", icon: "complaint", perm: "complaints", view: complaints },
  { id: "warehouse", label: "المخازن والعهدة", icon: "store", perm: "warehouse_view", view: warehouse },
  { id: "finance", label: "الحسابات والمرتبات", icon: "finance", perm: "finance_view", view: finance },
  { id: "docs", label: "المستندات والتحصيل", icon: "finance", perm: "finance_view", view: docsPage },
  { id: "reports", label: "تقارير الفنيين", icon: "chart", perm: "reports", view: reports },
  { id: "performance", label: "الأداء والنشاط", icon: "dashboard", perm: "reports", view: performancePage },
  { id: "team", label: "المستخدمون والرواتب", icon: "team", adminOnly: true, salaryManagerOnly: true, view: team },
  { id: "customers", label: "العملاء", icon: "team", perm: "orders_view", view: customersPage },
  { id: "schedule", label: "الجدول الأسبوعي", icon: "followup", perm: "orders_manage", view: schedulePage },
  { id: "recycle", label: "سلة المحذوفات", icon: "archive", adminOnly: true, view: recyclePage },
  { id: "analytics", label: "التحليلات والربحية", icon: "chart", perm: "finance_view", view: analyticsPage },
  { id: "texp", label: "مصروفات الفنيين", icon: "finance", perm: "finance_view", view: expensesPage },
  { id: "stock", label: "النواقص والجرد", icon: "store", perm: "warehouse_view", view: stockPage },
  { id: "field", label: "الفريق الميداني", icon: "team", perm: "orders_manage", view: fieldPage },
  { id: "ann", label: "الإعلانات", icon: "bell", always: true, view: announcementsPage },
  { id: "audit", label: "سجل التدقيق", icon: "lock", adminOnly: true, view: auditPage },
  { id: "backup", label: "النسخ والتقارير", icon: "archive", adminOnly: true, view: backupPage },
  { id: "kb", label: "مكتبة الأعطال والضمان", icon: "settings", perm: "kb_manage", view: kbPage },
  { id: "leaves", label: "الإجازات والمأموريات", icon: "team", always: true, view: leavesPage },
  { id: "chat", label: "محادثات الفريق", icon: "chat", always: true, view: chat },
  { id: "settings", label: "الإعدادات والكتالوج", icon: "settings", adminOnly: true, view: settings },
];

async function logout() { try { await api("POST", "/api/auth/logout"); } catch {} stopChatRealtime(); user = null; loginScreen(); }

function staffShell() {
  const items = NAV.filter(n => n.always || (n.adminOnly ? user.role === "admin" || (n.salaryManagerOnly && hasPerm(user, "salary_manage")) : hasPerm(user, n.perm)));
  const content = h("div", { id: "content" }), title = h("h1", null, "");
  if (!items.length) { app.replaceChildren(h("div", { class: "auth" }, h("div", { class: "auth-card" }, brand(), h("h1", { style: "margin-top:20px" }, "لا توجد صلاحيات"), h("p", { class: "sub" }, "حسابك نشط لكن لم يُمنح أي صلاحية بعد. تواصل مع مدير النظام."), h("button", { class: "btn block", onClick: logout }, "تسجيل الخروج")))); return; }
  const links = items.map(n => h("a", { href: `#/${n.id}`, "data-id": n.id }, icon(n.icon), n.label, h("span", { class: "count", id: `cnt-${n.id}`, hidden: true })));
  setTimeout(() => import("./pages/chat.js").then(m => m.refreshUnread()), 300);
  const sidebar = h("aside", { class: "sidebar", id: "sidebar" }, brand(), h("div", { class: "nav-label" }, "المركز التشغيلي"), h("nav", { class: "nav" }, links),
    h("div", { class: "side-foot" }, h("div", { class: "me-row" }, h("button", { class: "me", onClick: () => editProfilePhoto(user, refreshAvatar), title: "تغيير الصورة الشخصية" }, avatar(user, "avatar user-avatar"), h("span", { style: "flex:1" }, h("b", null, user.displayName), h("small", null, user.roleLabel))), h("button", { class: "icon-btn side-logout", onClick: logout, title: "تسجيل الخروج", "aria-label": "تسجيل الخروج" }, icon("logout")))));
  const close = () => { sidebar.classList.remove("open"); document.querySelector(".scrim")?.remove(); };
  const menu = h("button", { class: "icon-btn menu-btn", "aria-label": "القائمة", onClick: () => { sidebar.classList.add("open"); document.body.append(h("div", { class: "scrim", onClick: close })); } }, icon("menu", 22));
  app.replaceChildren(h("div", { class: "shell" }, sidebar, h("div", { class: "main" }, h("header", { class: "topbar" }, menu, title, h("span", { class: "grow" }), bellButton("icon-btn"), h("button", { class: "btn sm ghost", type: "button", title: "بحث شامل (/)", onClick: () => openGlobalSearch(user) }, icon("search", 18), "بحث")), content)));
  let routeToken = 0;
  async function route() {
    close(); const token = ++routeToken;
    const id = (location.hash.match(/^#\/(\w+)/) || [])[1]; const n = items.find(x => x.id === id) || items[0];
    const params = Object.fromEntries(new URLSearchParams((location.hash.split("?")[1] || "")));
    if (!id || n.id !== id) { location.replace(`#/${n.id}`); return; }
    links.forEach(a => a.classList.toggle("active", a.dataset.id === n.id)); title.textContent = n.label; document.title = `${n.label} · Golden`;
    const pane = h("div", { class: "route-pane" }, h("div", { class: "page" }, h("div", { class: "boot" }, h("span", { class: "spinner" }))));
    content.replaceChildren(pane);   // كل مسار له حاوية مستقلة: أي عرض متأخر يرسم في حاوية منفصلة ولا يفسد الصفحة الحالية
    try { await n.view(pane, user, params); } catch (e) { if (token !== routeToken) return; pane.replaceChildren(h("div", { class: "page" }, h("div", { class: "form-error" }, e.message))); }
  }
  window.onhashchange = route; route();
  badges();
}
async function badges() {
  try { const d = await api("GET", "/api/dashboard"); const set = (id, n) => { const el = document.getElementById(`cnt-${id}`); if (el) { el.textContent = n; el.hidden = !n; } }; set("followup", d.counts?.pendingFollowup); set("orders", d.unassigned); set("complaints", d.openComplaints); set("warehouse", d.warehouse?.openRequests); set("finance", d.pendingAdvances); set("leaves", d.pendingLeaves); set("texp", d.pendingExpenses); } catch {}
}
window.addEventListener("golden:badges", badges);
window.addEventListener("golden:chat-unread", e => { const el = document.getElementById("cnt-chat"); if (el) { el.textContent = e.detail; el.hidden = !e.detail; } });

function techShell() {
  const content = h("div", { id: "content" });
  app.replaceChildren(h("div", { class: "tech-shell" }, h("header", { class: "tech-top" }, brand(), h("span", { class: "grow" }), h("button", { class: "tech-profile", title: "تغيير الصورة الشخصية", onClick: () => editProfilePhoto(user, refreshAvatar) }, avatar(user, "avatar user-avatar")), h("button", { class: "icon-btn tech-chat-btn", "aria-label": "محادثات الفريق", title: "محادثات الفريق", onClick: () => openChat(user) }, icon("chat"), h("span", { class: "nav-badge", id: "cnt-chat", hidden: true })), h("button", { class: "icon-btn", "aria-label": "تسجيل الخروج", onClick: logout }, icon("logout"))), content));
  techHome(content, user);
  import("./pages/chat.js").then(m => m.refreshUnread());
}

function refreshAvatar(updated) {
  user = updated;
  document.querySelectorAll(".user-avatar").forEach(old => { const cls = old.className.replace(/\bavatar-photo\b/g, "").trim(); old.replaceWith(avatar(user, cls)); });
}

/* ───── تتبع الطلب للعميل (عام) ───── */
async function trackScreen(token) {
  const box = h("div", { class: "auth-card" }, brand(), h("div", { class: "boot" }, h("span", { class: "spinner" })));
  app.replaceChildren(h("div", { class: "auth" }, box));
  try {
    const d = await api("GET", `/api/public/track/${encodeURIComponent(token)}`);
    box.replaceChildren(brand(), h("div", { class: "track" }, h("h2", null, `أهلًا ${d.customer}`), h("p", { class: "muted" }, `طلب رقم ${d.number}${d.device ? ` — ${d.device}` : ""}`), h("span", { class: "badge gold" }, d.status), d.technician && h("p", null, `الفني: ${d.technician}`), d.scheduledFor && h("p", null, `الموعد: ${d.scheduledFor}`), h("div", null, d.steps.map(s => h("div", { class: `track-step ${s.done ? "done" : ""}` }, h("i"), h("b", null, s.label))))));
  } catch (e) { box.replaceChildren(brand(), h("p", { class: "form-error" }, e.message)); }
}
/* ───── صفحة تقييم العميل (عامة، بدون تسجيل دخول) ───── */
async function feedbackScreen(token) {
  const box = h("div", { class: "auth-card" }, brand(), h("div", { class: "boot" }, h("span", { class: "spinner" })));
  app.replaceChildren(h("div", { class: "auth" }, box));
  const show = (...k) => box.replaceChildren(brand(), ...k);
  try {
    const i = await api("GET", `/api/public/feedback/${encodeURIComponent(token)}`);
    if (i.rated) return show(h("h1", { style: "margin-top:20px" }, "شكرًا لك ", h("em", null, "🙏")), h("p", { class: "sub" }, "تم استلام تقييمك لهذه الزيارة من قبل."));
    let rating = 0; const stars = [], comment = h("textarea", { placeholder: "اكتب ملاحظاتك (اختياري)" }), err = h("div", { class: "form-error", hidden: true }), btn = h("button", { class: "btn gold lg block", type: "submit" }, "إرسال التقييم");
    const paint = () => stars.forEach((b, n) => { b.classList.toggle("on", n < rating); b.setAttribute("aria-checked", n + 1 === rating); });
    for (let n = 1; n <= 5; n++) stars.push(h("button", { type: "button", class: "star", role: "radio", "aria-label": `${n} من 5`, onClick: () => { rating = n; paint(); } }, "★"));
    show(h("span", { class: "eyebrow", style: "margin-top:22px" }, "رأيك يهمنا"), h("h1", null, `أهلاً ${i.customerName}`), h("p", { class: "sub" }, `كيف كانت زيارة الفني ${i.technicianName}؟`),
      h("form", { onSubmit: async e => { e.preventDefault(); err.hidden = true; if (!rating) { err.textContent = "اختر عدد النجوم أولاً"; err.hidden = false; return; } btn.disabled = true; try { await api("POST", `/api/public/feedback/${encodeURIComponent(token)}`, { rating, comment: comment.value }); show(h("h1", { style: "margin-top:20px" }, "شكرًا لتقييمك"), h("p", { class: "sub" }, "وصلتنا ملاحظاتك وسنعمل على تحسين الخدمة دائمًا.")); } catch (x) { err.textContent = x.message; err.hidden = false; btn.disabled = false; } } }, err, h("div", { class: "stars", role: "radiogroup", "aria-label": "التقييم" }, stars), field("ملاحظاتك", comment), btn));
  } catch (e) { show(h("h1", { style: "margin-top:20px" }, "الرابط غير صالح"), h("p", { class: "sub" }, e.message)); }
}

function start() {
  window.onhashchange = null;
  if (!user) return loginScreen();
  if (user.mustChangePassword) return changePasswordScreen();
  startChatRealtime(user); bindSearchShortcut(user);
  user.role === "technician" ? techShell() : staffShell();
  startNotifications(user);
}
window.addEventListener("golden:unauth", () => { if (user) { user = null; toast("انتهت الجلسة، سجّل الدخول من جديد", "err"); loginScreen(); } });

if ("serviceWorker" in navigator && !isNative) navigator.serviceWorker.register("/sw.js").catch(() => {});
const fb = location.hash.match(/^#\/feedback\/([\w-]+)/);
const trk = location.hash.match(/^#\/track\/([a-f0-9]+)/);
if (fb) feedbackScreen(fb[1]); else if (trk) trackScreen(trk[1]); else (async () => { try { user = (await api("GET", "/api/auth/me")).user; } catch { user = null; } start(); })();
