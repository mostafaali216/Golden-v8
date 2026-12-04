/* Golden Go — غلاف تطبيق أندرويد (هوية مستقلة عن الموقع).
   يعيد استخدام وحدات الصفحات والـ API نفسها، لكن بتجربة تطبيق: شاشة افتتاحية، دخول بصري، شريط تبويب سفلي عائم،
   أوراق سفلية، عناوين كبيرة متقلصة، سحب للتحديث، زر رجوع أندرويد، لمسات اهتزاز، وإشارة انقطاع الاتصال. */
import { h, api, toast, hasPerm, isNative, getServer, setServer, fmtNum } from "./ui.js";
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
import { chat, startChatRealtime, stopChatRealtime, refreshUnread } from "./pages/chat.js";
import { avatar, editProfilePhoto } from "./pages/profile.js";
import { loginWithOtp } from "./twofa.js";
import { initPickers } from "./pickers.js";
initPickers();
import { openGlobalSearch } from "./search.js";
import { initAppLock } from "./applock.js";
import { initPush, checkUpdate } from "./native.js";
import { bellButton, startNotifications, initPermissions } from "./notify.js";
import { gi, buzz, sheets, openSheet as sheet, themeSwitch } from "./gk.js";

const app = document.getElementById("app");
let user = null;
let unreadChat = 0;
const badgeMap = {};
const bootAt = performance.now();

const Cap = () => window.Capacitor?.Plugins || {};

/* ───── الشاشة الافتتاحية ───── */
function hideSplash() {
  const sp = document.getElementById("splash"); if (!sp || sp.dataset.done) return; sp.dataset.done = "1";
  const wait = Math.max(0, 1100 - (performance.now() - bootAt));
  setTimeout(() => { sp.classList.add("out"); setTimeout(() => sp.remove(), 520); try { Cap().SplashScreen?.hide?.(); } catch {} }, wait);
}

/* ───── شاشة الدخول ───── */
function brandMark(size = "") { return h("img", { class: `gg-mark ${size}`, src: "/img/logo-go.png", alt: "Golden" }); }

function loginScreen() {
  document.body.classList.remove("gg-in");
  const err = h("div", { class: "gg-err", hidden: true });
  const u = h("input", { id: "u", autocomplete: "username", placeholder: "اسم المستخدم", autocapitalize: "off", spellcheck: "false" });
  const p = h("input", { id: "p", type: "password", autocomplete: "current-password", placeholder: "كلمة المرور" });
  const eye = h("button", { type: "button", class: "gg-eye", "aria-label": "إظهار كلمة المرور", onClick: () => { p.type = p.type === "password" ? "text" : "password"; eye.classList.toggle("on", p.type === "text"); } }, gi("eye", 20));
  const r = h("input", { type: "checkbox", checked: true });
  const srv = isNative ? h("input", { id: "srv", inputmode: "url", dir: "ltr", autocapitalize: "off", spellcheck: "false", placeholder: "https://example.com", value: getServer() }) : null;
  const srvHost = () => { try { return new URL(getServer()).host; } catch { return ""; } };
  const srvRow = srv && h("div", { class: `gg-srv ${getServer() ? "" : "open"}` },
    h("button", { type: "button", class: "gg-srv-toggle", onClick: e => e.currentTarget.parentElement.classList.toggle("open") }, gi("server", 18), h("span", null, getServer() ? `الخادم: ${srvHost()}` : "عنوان الخادم مطلوب"), h("em", null, "تغيير")),
    h("label", { class: "gg-input ltr" }, gi("server", 20), srv));
  const btn = h("button", { class: "gg-btn gold", type: "submit" }, h("span", null, "دخول"), gi("back", 20));
  const form = h("form", { class: "gg-login-card", onSubmit: async e => {
    e.preventDefault(); err.hidden = true; btn.disabled = true; btn.classList.add("busy");
    try {
      if (srv) { const v = srv.value.trim(); if (!/^https?:\/\/[^\s/]+/i.test(v)) throw new Error("اكتب عنوان الخادم كاملًا مثل https://example.com"); setServer(v); }
      user = (await loginWithOtp(api, { username: u.value, password: p.value, remember: r.checked, client: isNative ? "app" : undefined })); buzz(14); start();
    } catch (ex) { err.textContent = ex.message; err.hidden = false; btn.disabled = false; btn.classList.remove("busy"); p.value = ""; p.focus(); buzz([20, 40, 20]); }
  } },
    h("h2", null, "أهلاً بعودتك"), h("p", { class: "gg-sub" }, "سجّل الدخول لمتابعة زياراتك ومهامك"),
    err, srvRow,
    h("label", { class: "gg-input" }, gi("userfield", 20), u), h("label", { class: "gg-input" }, gi("lock", 20), p, eye),
    h("label", { class: "gg-check" }, r, h("i"), "تذكّرني على هذا الجهاز"), btn);
  app.replaceChildren(h("div", { class: "gg-login" }, h("div", { class: "gg-login-hero" }, h("div", { class: "gg-hero-glow" }), brandMark("xl"), h("h1", null, "Golden ", h("em", null, "Go")), h("p", null, "مركز الصيانة الذكي في جيبك")), form));
  hideSplash();
}

function changePasswordScreen() {
  const err = h("div", { class: "gg-err", hidden: true });
  const c = h("input", { type: "password", autocomplete: "current-password", placeholder: "كلمة المرور الحالية (المؤقتة)" }), n = h("input", { type: "password", autocomplete: "new-password", placeholder: "كلمة المرور الجديدة" }), n2 = h("input", { type: "password", autocomplete: "new-password", placeholder: "تأكيد كلمة المرور الجديدة" });
  const form = h("form", { class: "gg-login-card", onSubmit: async e => {
    e.preventDefault(); err.hidden = true;
    if (n.value !== n2.value) { err.textContent = "كلمتا المرور غير متطابقتين"; err.hidden = false; return; }
    try { await api("POST", "/api/auth/change-password", { currentPassword: c.value, newPassword: n.value }); toast("تم تغيير كلمة المرور"); user = (await api("GET", "/api/auth/me")).user; start(); }
    catch (ex) { err.textContent = ex.message; err.hidden = false; }
  } }, h("h2", null, "تأمين حسابك"), h("p", { class: "gg-sub" }, "هذه كلمة مرور مؤقتة. اختر كلمة جديدة (12 حرفًا على الأقل بحروف وأرقام)."), err,
    h("label", { class: "gg-input" }, gi("lock", 20), c), h("label", { class: "gg-input" }, gi("lock", 20), n), h("label", { class: "gg-input" }, gi("lock", 20), n2), h("button", { class: "gg-btn gold", type: "submit" }, h("span", null, "حفظ ومتابعة"), gi("back", 20)));
  app.replaceChildren(h("div", { class: "gg-login" }, h("div", { class: "gg-login-hero sm" }, h("div", { class: "gg-hero-glow" }), brandMark("lg")), form));
  hideSplash();
}

/* ───── التنقل ───── */
const NAV = [
  { id: "dashboard", label: "لوحة الإحصائيات", short: "الرئيسية", icon: "dashboard", perm: "dashboard", view: dashboard },
  { id: "orders", label: "البلاغات والتوزيع", short: "البلاغات", icon: "orders", perm: "orders_view", view: orders },
  { id: "followup", label: "المتابعة والاعتماد", short: "المتابعة", icon: "followup", perm: "followup", view: followup },
  { id: "archive", label: "أرشيف الزيارات", short: "الأرشيف", icon: "archive", perm: "archive", view: archive },
  { id: "complaints", label: "الشكاوى", short: "الشكاوى", icon: "complaint", perm: "complaints", view: complaints },
  { id: "warehouse", label: "المخازن والعهدة", short: "المخازن", icon: "store", perm: "warehouse_view", view: warehouse },
  { id: "finance", label: "الحسابات والمرتبات", short: "الحسابات", icon: "finance", perm: "finance_view", view: finance },
  { id: "docs", label: "المستندات والتحصيل", short: "المستندات", icon: "finance", perm: "finance_view", view: docsPage },
  { id: "reports", label: "تقارير الفنيين", short: "التقارير", icon: "reports", perm: "reports", view: reports },
  { id: "performance", label: "الأداء والنشاط", short: "الأداء", icon: "reports", perm: "reports", view: performancePage },
  { id: "team", label: "المستخدمون والرواتب", short: "المستخدمون", icon: "team", adminOnly: true, salaryManagerOnly: true, view: team },
  { id: "customers", label: "العملاء", short: "العملاء", icon: "team", perm: "orders_view", view: customersPage },
  { id: "schedule", label: "الجدول الأسبوعي", short: "الجدول", icon: "followup", perm: "orders_manage", view: schedulePage },
  { id: "recycle", label: "سلة المحذوفات", short: "المحذوفات", icon: "archive", adminOnly: true, view: recyclePage },
  { id: "analytics", label: "التحليلات والربحية", short: "التحليلات", icon: "chart", perm: "finance_view", view: analyticsPage },
  { id: "texp", label: "مصروفات الفنيين", short: "المصروفات", icon: "finance", perm: "finance_view", view: expensesPage },
  { id: "stock", label: "النواقص والجرد", short: "الجرد", icon: "store", perm: "warehouse_view", view: stockPage },
  { id: "field", label: "الفريق الميداني", short: "الميداني", icon: "team", perm: "orders_manage", view: fieldPage },
  { id: "ann", label: "الإعلانات", short: "الإعلانات", icon: "bell", always: true, view: announcementsPage },
  { id: "audit", label: "سجل التدقيق", short: "التدقيق", icon: "lock", adminOnly: true, view: auditPage },
  { id: "backup", label: "النسخ والتقارير", short: "النسخ", icon: "archive", adminOnly: true, view: backupPage },
  { id: "kb", label: "مكتبة الأعطال والضمان", short: "المكتبة", icon: "settings", perm: "kb_manage", view: kbPage },
  { id: "leaves", label: "الإجازات والمأموريات", short: "الإجازات", icon: "team", always: true, view: leavesPage },
  { id: "chat", label: "محادثات الفريق", short: "المحادثات", icon: "chat", always: true, view: chat },
  { id: "settings", label: "الإعدادات والكتالوج", short: "الإعدادات", icon: "settings", adminOnly: true, view: settings },
];

async function logout() {
  try { await api("POST", "/api/auth/logout"); } catch {}
  stopChatRealtime(); sheets.slice().forEach(s => s.close()); user = null; unreadChat = 0; loginScreen();
}

const roleDate = () => new Date().toLocaleDateString("ar-EG", { weekday: "long", day: "numeric", month: "long" });
const greet = () => { const hr = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, timeZone: "Africa/Cairo" }).format(new Date())); return hr < 5 ? "ليلة سعيدة" : hr < 12 ? "صباح الخير" : hr < 18 ? "مساء الخير" : "مساء النور"; };

function userCard() {
  const host = (() => { try { return new URL(getServer()).host; } catch { return ""; } })();
  return h("div", { class: "gg-me" },
    h("button", { class: "gg-me-av", onClick: () => editProfilePhoto(user, refreshAvatar), "aria-label": "تغيير الصورة الشخصية" }, avatar(user, "avatar user-avatar"), h("span", { class: "gg-me-cam" }, gi("camera", 14))),
    h("div", { class: "grow" }, h("b", null, user.displayName), h("small", null, user.roleLabel), host && h("small", { class: "gg-me-host" }, gi("server", 13), host)));
}

let routeToken = 0, currentRoute = null, goHome = null, refreshCurrent = null;

function staffShell() {
  const items = NAV.filter(n => n.always || (n.adminOnly ? user.role === "admin" || (n.salaryManagerOnly && hasPerm(user, "salary_manage")) : hasPerm(user, n.perm)));
  if (!items.length) { app.replaceChildren(h("div", { class: "gg-login" }, h("div", { class: "gg-login-hero sm" }, h("div", { class: "gg-hero-glow" }), brandMark("lg")), h("div", { class: "gg-login-card" }, h("h2", null, "لا توجد صلاحيات"), h("p", { class: "gg-sub" }, "حسابك نشط لكن لم يُمنح أي صلاحية بعد. تواصل مع مدير النظام."), h("button", { class: "gg-btn", onClick: logout }, "تسجيل الخروج")))); hideSplash(); return; }
  document.body.classList.add("gg-in"); document.body.classList.remove("gg-tech-mode");
  const primary = items.filter(n => n.id !== "chat").slice(0, 2), hasChat = items.some(n => n.id === "chat");
  const tabIds = [...primary.map(n => n.id), ...(hasChat ? ["chat"] : [])];
  const rest = () => items.filter(n => !tabIds.includes(n.id));
  const content = h("div", { id: "content", class: "gg-content" });
  const big = h("div", { class: "gg-large" }), bigEyebrow = h("small", null), bigTitle = h("h1", null);
  big.append(bigEyebrow, bigTitle);
  const compact = h("div", { class: "gg-appbar-title" });
  const refreshBtn = h("button", { class: "gg-icon-btn", "aria-label": "تحديث", onClick: () => { buzz(); refreshCurrent?.(); } }, gi("refresh", 22));
  const meBtn = h("button", { class: "gg-icon-btn gg-avatar-btn", "aria-label": "حسابي", onClick: openMore }, avatar(user, "avatar user-avatar"));
  const themeBtn = h("button", { class: "gg-icon-btn", "aria-label": "تبديل المظهر", onClick: () => { buzz(); const m = window.ggTheme.cycle(); toast({ dark: "المظهر: داكن", light: "المظهر: فاتح", auto: "المظهر: تلقائي" }[m]); } }, gi("contrast", 22));
  const searchBtn = h("button", { class: "gg-icon-btn", "aria-label": "بحث", onClick: () => { buzz(); openGlobalSearch(user); } }, gi("search", 22));
  const bar = h("header", { class: "gg-appbar" }, meBtn, compact, h("span", { class: "grow" }), searchBtn, bellButton("gg-icon-btn"), themeBtn, refreshBtn);
  const tabEls = new Map();
  const tab = (id, label, ico, onClick) => { const b = h("button", { class: "gg-tab", "data-tab": id, type: "button", onClick: () => { buzz(7); onClick(); } }, h("span", { class: "gg-tab-ico" }, gi(ico, 24), h("i", { class: "gg-badge", hidden: true })), h("span", { class: "gg-tab-lbl" }, label)); tabEls.set(id, b); return b; };
  const tabbar = h("nav", { class: "gg-tabbar", "aria-label": "التنقل" },
    ...primary.map(n => tab(n.id, n.short, n.icon, () => { location.hash = `#/${n.id}`; })),
    hasChat && tab("chat", "المحادثات", "chat", () => { location.hash = "#/chat"; }),
    tab("more", "المزيد", "more", openMore));
  function openMore() {
    const tiles = rest().map(n => h("button", { class: "gg-tile", type: "button", onClick: () => { s.close(); location.hash = `#/${n.id}`; } }, h("span", { class: "gg-tile-ico" }, gi(n.icon, 26), badgeMap[n.id] > 0 && h("i", { class: "gg-badge" }, fmtNum(badgeMap[n.id]))), h("span", null, n.short)));
    const s = sheet({ title: "", tall: true, body: [userCard(), tiles.length ? h("div", { class: "gg-grid" }, tiles) : null,
      h("div", { class: "gk-theme-wrap" }, h("small", null, "المظهر"), themeSwitch()),
      h("div", { class: "gg-sheet-actions" }, h("button", { class: "gg-row-btn", onClick: () => { s.close(); editProfilePhoto(user, refreshAvatar); } }, gi("camera", 22), "تغيير الصورة الشخصية"), h("button", { class: "gg-row-btn danger", onClick: () => { s.close(); logout(); } }, gi("logout", 22), "تسجيل الخروج")),
      h("div", { class: "gg-ver" }, "Golden Go · الإصدار 2.0")] });
  }
  app.replaceChildren(h("div", { class: "gg-shell" }, bar, h("main", { class: "gg-main" }, big, content), tabbar));
  setTimeout(() => refreshUnread(), 300);

  async function route() {
    sheets.slice().forEach(s => s.close());
    const token = ++routeToken;
    const id = (location.hash.match(/^#\/(\w+)/) || [])[1]; const n = items.find(x => x.id === id) || items[0];
    const params = Object.fromEntries(new URLSearchParams((location.hash.split("?")[1] || "")));
    if (!id || n.id !== id) { location.replace(`#/${n.id}`); return; }
    currentRoute = n.id;
    const isHome = n.id === items[0].id;
    bigEyebrow.textContent = isHome ? `${greet()}، ${user.displayName.split(" ")[0]}` : "Golden Go"; bigTitle.textContent = isHome ? "نظرة عامة" : n.label; compact.textContent = n.label; document.title = `${n.label} · Golden Go`;
    document.body.dataset.route = n.id;
    const inTab = tabIds.includes(n.id);
    tabEls.forEach((b, k) => b.classList.toggle("on", k === n.id || (k === "more" && !inTab)));
    const pane = h("div", { class: "route-pane gg-pane" }, h("div", { class: "page" }, h("div", { class: "gg-loading" }, h("span", { class: "spinner" }))));
    content.replaceChildren(pane); window.scrollTo(0, 0);
    try { await n.view(pane, user, params); } catch (e) { if (token !== routeToken) return; pane.replaceChildren(h("div", { class: "page" }, h("div", { class: "form-error" }, e.message))); }
    badges();
  }
  goHome = () => { if (currentRoute === items[0].id) return false; location.hash = `#/${items[0].id}`; return true; };
  refreshCurrent = () => route();
  window.onhashchange = route; route(); paintBadges = () => {
    const set = (id, n) => { const el = tabEls.get(id)?.querySelector(".gg-badge"); if (el) { el.textContent = n > 99 ? "99+" : n; el.hidden = !n; } };
    set("chat", unreadChat); primary.forEach(n => set(n.id, badgeMap[n.id] || 0)); set("more", rest().reduce((a, n) => a + (badgeMap[n.id] || 0), 0));
  };
  paintBadges();
}

let paintBadges = () => {};
async function badges() {
  if (!user || user.role === "technician") return;
  try { const d = await api("GET", "/api/dashboard"); badgeMap.followup = d.counts?.pendingFollowup || 0; badgeMap.orders = d.unassigned || 0; badgeMap.complaints = d.openComplaints || 0; badgeMap.warehouse = d.warehouse?.openRequests || 0; badgeMap.finance = d.pendingAdvances || 0; badgeMap.leaves = d.pendingLeaves || 0; badgeMap.texp = d.pendingExpenses || 0; paintBadges(); } catch {}
}
window.addEventListener("golden:badges", badges);
window.addEventListener("golden:chat-unread", e => { unreadChat = Number(e.detail) || 0; paintBadges(); });

/* ───── غلاف الفني (تطبيق ميداني) ───── */
function techShell() {
  document.body.classList.add("gg-in", "gg-tech-mode");
  const content = h("div", { id: "content", class: "gg-content" });
  const refreshBtn = h("button", { class: "gg-icon-btn", "aria-label": "تحديث", onClick: () => { buzz(); refreshCurrent?.(); } }, gi("refresh", 22));
  const meBtn = h("button", { class: "gg-icon-btn gg-avatar-btn", "aria-label": "حسابي", onClick: openMore }, avatar(user, "avatar user-avatar"));
  const themeBtn = h("button", { class: "gg-icon-btn", "aria-label": "تبديل المظهر", onClick: () => { buzz(); const m = window.ggTheme.cycle(); toast({ dark: "المظهر: داكن", light: "المظهر: فاتح", auto: "المظهر: تلقائي" }[m]); } }, gi("contrast", 22));
  const bar = h("header", { class: "gg-appbar gg-tech-bar" }, meBtn, h("div", { class: "gg-tech-id" }, h("small", null, greet()), h("b", null, user.displayName)), h("span", { class: "grow" }), bellButton("gg-icon-btn"), themeBtn, refreshBtn);
  const chips = () => Array.from(content.querySelectorAll(".tech-tabs .chip"));
  const go = i => { const c = chips()[i]; if (c) c.click(); };
  const tabEls = new Map();
  const tab = (id, label, ico, onClick) => { const b = h("button", { class: "gg-tab", "data-tab": id, type: "button", onClick: () => { buzz(7); onClick(); } }, h("span", { class: "gg-tab-ico" }, gi(ico, 24), h("i", { class: "gg-badge", hidden: true })), h("span", { class: "gg-tab-lbl" }, label)); tabEls.set(id, b); return b; };
  const tabbar = h("nav", { class: "gg-tabbar", "aria-label": "التنقل" },
    tab("jobs", "زياراتي", "visits", () => go(0)), tab("archive", "المنجزة", "done", () => go(1)), tab("chat", "المحادثات", "chat", () => import("./pages/chat.js").then(m => m.openChat(user))), tab("more", "المزيد", "more", openMore));
  function openMore() {
    const entries = [["statement", "كشف حسابي", "finance", 2], ["custody", "عهدتي", "store", 3], ["adv", "السلف", "wallet2", 4], ["leave", "إجازاتي", "team", 5], ["notes", "الإشعارات", "bell", 6], ["day", "يومي (حضور/هدف)", "visits", 7], ["ann", "الإعلانات", "chat", 8]];
    const s = sheet({ title: "", tall: true, body: [userCard(), h("div", { class: "gg-grid" }, entries.map(([k, l, ico, i]) => h("button", { class: "gg-tile", type: "button", onClick: () => { s.close(); go(i); } }, h("span", { class: "gg-tile-ico" }, gi(ico === "wallet2" ? "finance" : ico, 26)), h("span", null, l)))),
      h("div", { class: "gk-theme-wrap" }, h("small", null, "المظهر"), themeSwitch()),
      h("div", { class: "gg-sheet-actions" }, h("button", { class: "gg-row-btn", onClick: () => { s.close(); editProfilePhoto(user, refreshAvatar); } }, gi("camera", 22), "تغيير الصورة الشخصية"), h("button", { class: "gg-row-btn danger", onClick: () => { s.close(); logout(); } }, gi("logout", 22), "تسجيل الخروج")),
      h("div", { class: "gg-ver" }, "Golden Go · الإصدار 2.0")] });
  }
  app.replaceChildren(h("div", { class: "gg-shell gg-tech" }, bar, h("main", { class: "gg-main" }, content), tabbar));
  techHome(content, user);
  refreshUnread();
  refreshCurrent = () => { const on = chips().findIndex(c => c.classList.contains("on")); on >= 0 ? go(on) : go(0); };
  goHome = () => { const c = chips(); if (!c.length) { const back = content.querySelector(".tech-main > .btn.sm, .tech-main .btn.sm"); if (back) { back.click(); return true; } return false; } if (c[0].classList.contains("on")) return false; c[0].click(); return true; };
  /* تمييز التبويب النشط حسب شريط الرقاقات الداخلي */
  techSync = () => {
    const c = chips(), idx = c.findIndex(x => x.classList.contains("on"));
    tabEls.forEach((b, k) => b.classList.toggle("on", (k === "jobs" && idx === 0) || (k === "archive" && idx === 1) || (k === "more" && idx > 1)));
    const notes = c[5]?.querySelector(".dot"); const mb = tabEls.get("more")?.querySelector(".gg-badge"); if (mb) { mb.textContent = notes?.textContent || ""; mb.hidden = !notes; }
    document.body.classList.toggle("gg-detail", !c.length);
  };
  paintBadges = () => { const el = tabEls.get("chat")?.querySelector(".gg-badge"); if (el) { el.textContent = unreadChat > 99 ? "99+" : unreadChat; el.hidden = !unreadChat; } };
  paintBadges(); techSync();
}
let techSync = () => {};

function refreshAvatar(updated) {
  user = updated;
  document.querySelectorAll(".user-avatar").forEach(old => { const cls = old.className.replace(/\bavatar-photo\b/g, "").trim(); old.replaceWith(avatar(user, cls)); });
}

/* ───── صفحة تقييم العميل (عامة) ───── */
async function feedbackScreen(token) {
  const box = h("div", { class: "gg-login-card gg-center" }, h("div", { class: "gg-loading" }, h("span", { class: "spinner" })));
  app.replaceChildren(h("div", { class: "gg-login" }, h("div", { class: "gg-login-hero sm" }, h("div", { class: "gg-hero-glow" }), brandMark("lg")), box)); hideSplash();
  const show = (...k) => box.replaceChildren(...k);
  try {
    const i = await api("GET", `/api/public/feedback/${encodeURIComponent(token)}`);
    if (i.rated) return show(h("h2", null, "شكرًا لك 🙏"), h("p", { class: "gg-sub" }, "تم استلام تقييمك لهذه الزيارة من قبل."));
    let rating = 0; const stars = [], comment = h("textarea", { class: "gg-area", placeholder: "اكتب ملاحظاتك (اختياري)" }), err = h("div", { class: "gg-err", hidden: true }), btn = h("button", { class: "gg-btn gold", type: "submit" }, "إرسال التقييم");
    const paint = () => stars.forEach((b, n) => { b.classList.toggle("on", n < rating); b.setAttribute("aria-checked", n + 1 === rating); });
    for (let n = 1; n <= 5; n++) stars.push(h("button", { type: "button", class: "star", role: "radio", "aria-label": `${n} من 5`, onClick: () => { rating = n; paint(); buzz(8); } }, "★"));
    show(h("h2", null, `أهلاً ${i.customerName}`), h("p", { class: "gg-sub" }, `كيف كانت زيارة الفني ${i.technicianName}؟`),
      h("form", { onSubmit: async e => { e.preventDefault(); err.hidden = true; if (!rating) { err.textContent = "اختر عدد النجوم أولاً"; err.hidden = false; return; } btn.disabled = true; try { await api("POST", `/api/public/feedback/${encodeURIComponent(token)}`, { rating, comment: comment.value }); show(h("h2", null, "شكرًا لتقييمك"), h("p", { class: "gg-sub" }, "وصلتنا ملاحظاتك وسنعمل على تحسين الخدمة دائمًا.")); } catch (x) { err.textContent = x.message; err.hidden = false; btn.disabled = false; } } }, err, h("div", { class: "stars", role: "radiogroup", "aria-label": "التقييم" }, stars), comment, btn));
  } catch (e) { show(h("h2", null, "الرابط غير صالح"), h("p", { class: "gg-sub" }, e.message)); }
}

function start() {
  window.onhashchange = null; currentRoute = null; goHome = null; refreshCurrent = null; paintBadges = () => {}; techSync = () => {};
  if (!user) return loginScreen();
  if (user.mustChangePassword) return changePasswordScreen();
  startChatRealtime(user);
  initPush(); checkUpdate(); initAppLock();
  user.role === "technician" ? techShell() : staffShell();
  startNotifications(user); setTimeout(initPermissions, 1500);
  hideSplash();
}
window.addEventListener("golden:unauth", () => { if (user) { user = null; toast("انتهت الجلسة، سجّل الدخول من جديد", "err"); loginScreen(); } });

/* ───── سلوكيات التطبيق العامة ───── */
/* بطاقات بدل الجداول: نسخ عناوين الأعمدة إلى data-label لكل خلية */
let rafMut = 0;
function onMutate() {
  rafMut = 0;
  document.querySelectorAll("table.tbl:not([data-gg])").forEach(t => {
    t.dataset.gg = "1";
    const heads = Array.from(t.querySelectorAll("thead th")).map(x => x.textContent.trim());
    t.querySelectorAll("tbody tr").forEach(tr => Array.from(tr.children).forEach((td, i) => { if (heads[i] && !td.dataset.label) td.dataset.label = heads[i]; if (td.textContent.trim().length > 26) td.classList.add("gg-wide"); }));
  });
  /* صفوف أُضيفت بعد إنشاء الجدول */
  document.querySelectorAll("table.tbl[data-gg] tbody tr").forEach(tr => { if (tr.dataset.ggr) return; tr.dataset.ggr = "1"; const heads = Array.from(tr.closest("table").querySelectorAll("thead th")).map(x => x.textContent.trim()); Array.from(tr.children).forEach((td, i) => { if (heads[i] && !td.dataset.label) td.dataset.label = heads[i]; }); });
  techSync();
}
new MutationObserver(() => { if (!rafMut) rafMut = requestAnimationFrame(onMutate); }).observe(app, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });

/* العنوان الكبير يتقلص عند التمرير */
let scrollRaf = 0;
window.addEventListener("scroll", () => { if (scrollRaf) return; scrollRaf = requestAnimationFrame(() => { scrollRaf = 0; document.body.classList.toggle("gg-scrolled", window.scrollY > 46); }); }, { passive: true });

/* لوحة المفاتيح: أخفِ الشريط السفلي أثناء الكتابة */
document.addEventListener("focusin", e => { if (e.target.matches?.("input:not([type=checkbox]):not([type=radio]):not([type=file]), textarea, select")) document.body.classList.add("gg-kb"); });
document.addEventListener("focusout", () => setTimeout(() => { if (!document.activeElement?.matches?.("input:not([type=checkbox]):not([type=radio]):not([type=file]), textarea, select")) document.body.classList.remove("gg-kb"); }, 120));

/* اهتزاز خفيف عند اللمس */
document.addEventListener("click", e => { if (e.target.closest?.(".btn, .chip, .gg-btn, .job-main, .ja, .stat-link, .gg-tile, .choice")) buzz(6); }, true);

/* سحب للتحديث */
const ptr = h("div", { class: "gg-ptr", "aria-hidden": "true" }, h("span", { class: "spinner" }));
document.body.append(ptr);
(() => {
  let y0 = null, dy = 0, armed = false;
  const blocked = t => !user || sheets.length || document.querySelector(".overlay, .chat-layout, .gg-kb") || t.closest?.(".chips, .table-wrap, textarea, input, canvas, .tab-body .chips");
  document.addEventListener("touchstart", e => { y0 = null; if (window.scrollY > 2 || blocked(e.target)) return; y0 = e.touches[0].clientY; dy = 0; armed = false; }, { passive: true });
  document.addEventListener("touchmove", e => { if (y0 == null) return; dy = e.touches[0].clientY - y0; if (dy <= 0) { ptr.classList.remove("pull"); ptr.style.transform = ""; return; } const d = Math.min(dy * .5, 84); ptr.classList.add("pull"); ptr.style.transform = `translate(-50%, ${d}px) rotate(${d * 4}deg)`; if (d >= 62 && !armed) { armed = true; buzz(10); } }, { passive: true });
  document.addEventListener("touchend", () => { if (y0 == null) return; const fire = armed; y0 = null; ptr.classList.remove("pull"); ptr.style.transform = ""; if (fire) { ptr.classList.add("spin"); refreshCurrent?.(); setTimeout(() => ptr.classList.remove("spin"), 700); } });
})();

/* إشارة انقطاع الاتصال */
const offline = h("div", { class: "gg-offline", role: "status", hidden: true }, gi("wifioff", 18), "لا يوجد اتصال بالإنترنت");
document.body.append(offline);
const netState = () => { offline.hidden = navigator.onLine; document.body.classList.toggle("gg-off", !navigator.onLine); };
window.addEventListener("online", () => { netState(); toast("عاد الاتصال"); badges(); }); window.addEventListener("offline", netState); netState();

/* زر الرجوع في أندرويد */
function handleBack() {
  const top = sheets.at(-1); if (top) { top.close(); return true; }
  const pop = document.querySelector(".chat-popup"); if (pop) { pop.remove(); return true; }
  const lb = document.querySelector(".lightbox .lb-btn, .lb-top .lb-btn"); if (lb && document.querySelector(".lightbox")) { lb.click(); return true; }
  const ov = document.querySelector(".overlay"); if (ov) { (ov.querySelector(".chat-back") || ov.querySelector(".modal-head .icon-btn"))?.click(); return true; }
  const back = document.querySelector(".chat-layout.has-active .chat-back"); if (back) { back.click(); return true; }
  return goHome?.() || false;
}
window.__ggBack = handleBack;
try {
  const A = Cap().App;
  A?.addListener?.("backButton", () => { if (!handleBack()) A.exitApp?.(); });
  const SB = Cap().StatusBar; SB?.setStyle?.({ style: "DARK" }); SB?.setBackgroundColor?.({ color: "#07090f" });
} catch {}

const fb = location.hash.match(/^#\/feedback\/([\w-]+)/);
if (fb) feedbackScreen(fb[1]);
else (async () => { try { user = (await api("GET", "/api/auth/me")).user; } catch { user = null; } start(); })();
/* احتياطي: لا تبقِ الشاشة الافتتاحية أكثر من 6 ثوانٍ مهما حدث */
setTimeout(hideSplash, 6000);
