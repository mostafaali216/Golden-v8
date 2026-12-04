import { h, api, modal, field, toast, empty, pageHead, tabs, confirmBox, hasPerm, fmtMoney, fmtDateTime, icon, statTile } from "../ui.js";
import { orderNo } from "../orderno.js";
import { openSignaturePad } from "../signature.js";
import { docEditor } from "./docs.js";

const wrap = (...k) => h("div", { class: "dk-page gk-page" }, ...k);
const REASONS = { absent: "العميل غير موجود", refused: "العميل رفض الصيانة", part_missing: "قطعة غير متوفرة", address: "عنوان خاطئ/تعذر الوصول", reschedule: "طلب العميل التأجيل", other: "سبب آخر" };
const CLOSED = ["completed", "cancelled", "pending_followup"];
const hm = m => m == null ? "—" : `${Math.floor(m / 60)}س ${m % 60}د`;
const pos = () => new Promise(ok => { if (!navigator.geolocation) return ok({}); navigator.geolocation.getCurrentPosition(p => ok({ lat: p.coords.latitude, lng: p.coords.longitude }), () => ok({}), { enableHighAccuracy: false, timeout: 9000, maximumAge: 60000 }); });
const mapLink = (lat, lng) => `https://www.google.com/maps?q=${lat},${lng}`;

/** تصغير الصورة قبل الرفع (أقصى 1400px) */
export async function shrink(file, max = 1400) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
    const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); return c.toDataURL("image/jpeg", 0.82);
  } finally { URL.revokeObjectURL(url); }
}
const pickPhoto = () => new Promise(ok => { const i = h("input", { type: "file", accept: "image/*", hidden: true, onChange: () => ok(i.files[0] || null) }); document.body.append(i); i.addEventListener("cancel", () => ok(null)); i.click(); setTimeout(() => i.remove(), 60000); });

/* ───── علامة العميل (VIP / محظور) ───── */
export function flagModal(phone, name, done) {
  const sel = h("select", null, h("option", { value: "" }, "بدون علامة"), h("option", { value: "vip" }, "⭐ عميل VIP"), h("option", { value: "blocked" }, "⛔ قائمة سوداء")), note = h("input", { placeholder: "ملاحظة / سبب (إجباري للحظر)" });
  api("GET", `/api/customers/flag?phone=${encodeURIComponent(phone)}`).then(f => { sel.value = f.flag || ""; note.value = f.note || ""; }).catch(() => {});
  const m = modal({ title: "علامة العميل", subtitle: `${name || ""} ${phone}`, body: h("div", null, field("العلامة", sel), field("ملاحظة", note)), footer: h("button", { class: "btn gold", type: "button", onClick: async e => { const b = e.currentTarget; b.disabled = true; try { await api("PUT", "/api/customers/flag", { phone, name, flag: sel.value, note: note.value }); toast("تم الحفظ"); m.close(); done?.(); } catch (er) { toast(er.message, "err"); b.disabled = false; } } }, "حفظ") });
}
export function flagBanner(phone, onClick) {
  const box = h("div", { class: "flag-slot" });
  if (String(phone || "").replace(/\D/g, "").length >= 8) api("GET", `/api/customers/flag?phone=${encodeURIComponent(phone)}`).then(f => { if (f.flag) box.replaceChildren(h("div", { class: `flag-banner ${f.flag}`, role: "alert", onClick }, h("b", null, f.flag === "vip" ? "⭐ عميل VIP" : "⛔ عميل في القائمة السوداء"), f.note && h("span", null, f.note))); else box.replaceChildren(); }).catch(() => {});
  return box;
}

/* ───── تعذر الزيارة / إعادة الجدولة ───── */
export function incidentModal(o, done) {
  const sel = h("select", null, Object.entries(REASONS).map(([k, v]) => h("option", { value: k }, v))), date = h("input", { type: "date" }), note = h("input", { placeholder: "ملاحظة (اختياري)" });
  const m = modal({ title: "تعذر إتمام الزيارة", subtitle: `#${orderNo(o)} · ${o.customerName}`, body: h("div", { class: "form-grid" }, field("السبب", sel, { wide: true }), field("موعد جديد (اختياري، إجباري عند التأجيل)", date, { wide: true }), field("ملاحظة", note, { wide: true })), footer: h("button", { class: "btn gold", type: "button", onClick: async e => { const b = e.currentTarget; b.disabled = true; try { await api("POST", `/api/orders/${o.id}/incident`, { reason: sel.value, rescheduledFor: date.value || null, note: note.value }); toast("تم التسجيل"); m.close(); done?.(); } catch (er) { toast(er.message, "err"); b.disabled = false; } } }, "تسجيل") });
}

/* ───── الأقرب فنيًا ───── */
async function nearestModal(o, done) {
  const m = modal({ title: "اقتراح أقرب فني", subtitle: `#${orderNo(o)}`, body: h("div", { class: "boot" }, h("span", { class: "spinner" })) });
  try {
    const d = await api("GET", `/api/orders/${o.id}/nearest`);
    m.body.replaceChildren(h("div", { class: "leave-list" }, !d.hasCoords && h("p", { class: "muted" }, "رابط موقع العميل لا يحتوي إحداثيات، فالترتيب حسب الأقل ضغطًا."), d.techs.map((t, i) => h("div", { class: "leave-row" }, h("div", { class: "leave-main" }, h("b", null, `${i === 0 ? "⭐ " : ""}${t.name}`), h("span", null, t.distanceKm != null ? `${t.distanceKm} كم` : "الموقع غير متاح"), h("small", null, `${t.openOrders} طلب مفتوح`)), h("button", { class: "btn sm gold", type: "button", onClick: async e => { e.currentTarget.disabled = true; try { await api("POST", `/api/orders/${o.id}/assign`, { technicianId: t.id, scheduledFor: o.scheduledFor || null }); toast("تم التوزيع"); m.close(); done?.(); } catch (er) { toast(er.message, "err"); } } }, "إسناد")))));
  } catch (e) { m.body.replaceChildren(h("div", { class: "form-error" }, e.message)); }
}

/** لوحة عمليات الطلب (تُضاف داخل تفاصيل البلاغ في الموقع/الديسكتوب/الأندرويد + شاشة الفني) */
export function orderOpsPanel(o, user, refresh) {
  const tech = user.role === "technician", mgr = hasPerm(user, "orders_manage"), fin = hasPerm(user, "finance_manage"), open = !CLOSED.includes(o.status), box = h("div", { class: "sect ops-panel" });
  const btn = (ico, label, fn, cls = "") => h("button", { class: `btn sm ${cls}`, type: "button", onClick: fn }, icon(ico, 15), label);
  const photos = h("div", { class: "ops-photos" }), info = h("div", { class: "ops-info" });
  async function loadPhotos() {
    try {
      const l = await api("GET", `/api/orders/${o.id}/photos`);
      const grp = k => { const xs = l.filter(p => p.kind === k); return h("div", { class: "ops-ph-col" }, h("b", null, k === "before" ? "قبل الإصلاح" : "بعد الإصلاح"), h("div", { class: "ops-ph-row" }, xs.map(p => h("a", { class: "ops-ph", href: p.url, target: "_blank", rel: "noopener" }, h("img", { src: p.url, alt: k, loading: "lazy" }))), (mgr || tech) && xs.length < 8 && h("button", { class: "ops-add", type: "button", "aria-label": "إضافة صورة", onClick: async () => { const f = await pickPhoto(); if (!f) return; try { await api("POST", `/api/orders/${o.id}/photos`, { kind: k, dataBase64: await shrink(f) }); toast("تم رفع الصورة"); loadPhotos(); } catch (e) { toast(e.message, "err"); } } }, icon("camera", 20))));
      }; photos.replaceChildren(grp("before"), grp("after"));
    } catch { photos.replaceChildren(); }
  }
  async function loadInfo() {
    try {
      const [inc, ho] = await Promise.all([api("GET", `/api/orders/${o.id}/incidents`), api("GET", `/api/orders/${o.id}/handover`)]);
      info.replaceChildren(...inc.slice(0, 4).map(i => h("div", { class: "ops-inc" }, h("b", null, i.label), h("small", null, `${i.rescheduledFor ? `موعد جديد ${i.rescheduledFor} · ` : ""}${i.actor || ""} · ${fmtDateTime(i.at)}${i.note ? ` — ${i.note}` : ""}`))),
        ho.signed && h("div", { class: "ops-ho" }, h("b", null, "✔ تم تسليم الجهاز وتوقيع العميل"), h("small", null, `${ho.name || ""} · ${fmtDateTime(ho.at)}`), h("img", { src: ho.signature, alt: "توقيع التسليم" })));
    } catch { info.replaceChildren(); }
  }
  const acts = h("div", { class: "actions ops-acts" });
  if (mgr) acts.append(btn("alert", o.isUrgent ? "إلغاء العاجل" : "تعليم كعاجل", async () => { try { await api("POST", `/api/orders/${o.id}/urgent`, { urgent: !o.isUrgent }); toast(o.isUrgent ? "أُلغي العاجل" : "تم التعليم كعاجل"); refresh?.(); } catch (e) { toast(e.message, "err"); } }, o.isUrgent ? "danger" : ""));
  if ((mgr || tech) && open) acts.append(btn("clock", "تعذر / إعادة جدولة", () => incidentModal(o, () => { loadInfo(); refresh?.(); })));
  if (mgr && open) acts.append(btn("pin", "أقرب فني", () => nearestModal(o, refresh)));
  if (fin) acts.append(btn("file", "عرض سعر", () => docEditor({ type: "quote", order: o, done: () => toast("تم إنشاء عرض السعر ✓") })));
  if (mgr || tech) acts.append(btn("edit", "توقيع التسليم", async () => { const s = await openSignaturePad({ title: "توقيع العميل عند استلام الجهاز", hint: "العميل يوقّع باستلام الجهاز بعد الإصلاح" }); if (!s) return; try { await api("POST", `/api/orders/${o.id}/handover`, { signature: s, name: o.customerName }); toast("تم حفظ توقيع التسليم ✓"); loadInfo(); } catch (e) { toast(e.message, "err"); } }));
  if (!tech && o.phone1) acts.append(btn("users", "علامة العميل", () => flagModal(o.phone1, o.customerName, () => refresh?.())));
  box.append(h("h3", null, "عمليات الطلب"), o.isUrgent && h("div", { class: "flag-banner blocked" }, h("b", null, "🔴 طلب عاجل")), !tech && flagBanner(o.phone1), acts, info, photos);
  loadPhotos(); loadInfo(); return box;
}

/* ───── يومي الفني: حضور + هدف + عمولة + مصروفات + إعلانات ───── */
let beat = null;
export function startLocationBeat() {
  if (beat) return; const send = async () => { try { const a = await api("GET", "/api/me/attendance"); if (a.today && !a.today.outAt) { const p = await pos(); if (p.lat != null) await api("POST", "/api/me/location", p); } } catch { /* بدون إنترنت */ } };
  beat = setInterval(send, 5 * 60_000); setTimeout(send, 15_000);
}
export async function announcementsList(box, user, { limit = 50, onChange } = {}) {
  const list = await api("GET", "/api/announcements"), mgr = hasPerm(user, "orders_manage");
  box.replaceChildren(...(list.length ? list.slice(0, limit).map(a => h("article", { class: `ann ${a.pinned ? "pin" : ""} ${a.read ? "" : "new"}`, onClick: async () => { if (!a.read) { a.read = true; api("POST", `/api/announcements/${a.id}/read`, {}).catch(() => {}); onChange?.(); } } }, h("div", { class: "ann-top" }, h("b", null, `${a.pinned ? "📌 " : ""}${a.title}`), mgr && h("button", { class: "btn sm danger", type: "button", "aria-label": "حذف الإعلان", onClick: async e => { e.stopPropagation(); if (await confirmBox("حذف الإعلان؟", { danger: true })) { await api("DELETE", `/api/announcements/${a.id}`); announcementsList(box, user, { limit, onChange }); } } }, icon("trash", 14))), h("p", null, a.body), h("small", { class: "muted" }, `${a.author || ""} · ${fmtDateTime(a.at)}${a.readCount != null ? ` · قرأه ${a.readCount}/${a.total}` : ""}`))) : [empty("لا توجد إعلانات", "ستظهر هنا تعليمات الإدارة")]));
}
export async function announcementsPage(root, user) {
  const box = h("div", { class: "ann-list" }), mgr = hasPerm(user, "orders_manage");
  const compose = () => { const t = h("input", { placeholder: "العنوان" }), b = h("textarea", { rows: 4, placeholder: "نص الإعلان" }), p = h("input", { type: "checkbox" }); const m = modal({ title: "إعلان جديد", body: h("div", null, field("العنوان", t), field("النص", b), h("label", { class: "check" }, p, " تثبيت في الأعلى")), footer: h("button", { class: "btn gold", type: "button", onClick: async e => { const bt = e.currentTarget; bt.disabled = true; try { await api("POST", "/api/announcements", { title: t.value, body: b.value, pinned: p.checked }); toast("تم النشر وإشعار الفريق"); m.close(); announcementsList(box, user); } catch (er) { toast(er.message, "err"); bt.disabled = false; } } }, "نشر") }); };
  root.replaceChildren(wrap(pageHead("الفريق", "الإعلانات", "تعليمات وتنبيهات الإدارة مع معرفة من قرأها", mgr && h("button", { class: "btn gold", type: "button", onClick: compose }, icon("plus", 16), "إعلان جديد")), box)); await announcementsList(box, user);
}

function expenseForm(done) {
  const title = h("input", { placeholder: "البيان (مثال: بنزين زيارة المعادي)" }), amt = h("input", { type: "number", min: 1, inputmode: "decimal" }), cat = h("select", null, ["مواصلات", "بنزين", "وجبة", "أدوات", "أخرى"].map(c => h("option", { value: c }, c))); let img = null;
  const pv = h("small", { class: "muted" }, "لم تُرفق صورة الإيصال"), pick = h("button", { class: "btn sm", type: "button", onClick: async () => { const f = await pickPhoto(); if (f) { img = await shrink(f, 1100); pv.textContent = "✔ تم إرفاق الإيصال"; } } }, icon("camera", 15), "تصوير الإيصال");
  const m = modal({ title: "تسجيل مصروف", body: h("div", { class: "form-grid" }, field("البيان", title, { wide: true }), field("المبلغ", amt), field("النوع", cat), h("div", { class: "field wide" }, pick, pv)), footer: h("button", { class: "btn gold", type: "button", onClick: async e => { const b = e.currentTarget; b.disabled = true; try { await api("POST", "/api/me/expenses", { title: title.value, amount: amt.value, category: cat.value, receiptBase64: img }); toast("أُرسل للاعتماد"); m.close(); done?.(); } catch (er) { toast(er.message, "err"); b.disabled = false; } } }, "إرسال") });
}
const ST = { pending: ["بانتظار الاعتماد", "gold"], approved: ["معتمد", "green"], rejected: ["مرفوض", "red"] };
export async function dayPanel(box, user) {
  startLocationBeat();
  const att = h("section", { class: "card day-card" }), goal = h("section", { class: "card day-card" }), exp = h("section", { class: "card day-card" }), ann = h("section", { class: "card day-card" });
  async function loadAtt() {
    const a = await api("GET", "/api/me/attendance"), t = a.today, openShift = t && !t.outAt;
    att.replaceChildren(h("h3", null, "حضوري اليوم"), h("p", { class: "muted" }, !t ? "لم تسجل حضورك بعد" : openShift ? `حضور ${fmtDateTime(t.inAt)} — الوردية مفتوحة` : `انصراف ${fmtDateTime(t.outAt)} · ${hm(t.minutes)}`),
      h("button", { class: `btn ${openShift ? "danger" : "gold"} block`, type: "button", onClick: async e => { const b = e.currentTarget; b.disabled = true; try { const p = await pos(); await api("POST", "/api/me/attendance", { action: openShift ? "out" : "in", ...p }); toast(openShift ? "تم تسجيل الانصراف" : p.lat != null ? "تم تسجيل الحضور مع موقعك" : "تم تسجيل الحضور (بدون موقع)"); loadAtt(); } catch (er) { toast(er.message, "err"); b.disabled = false; } } }, icon(openShift ? "clock" : "check", 17), openShift ? "تسجيل انصراف" : t ? "تسجيل حضور مرة أخرى" : "تسجيل حضور"),
      h("small", { class: "muted" }, "موقعك يُشارك مع الإدارة أثناء الوردية المفتوحة فقط."), a.recent.length > 1 && h("div", { class: "day-hist" }, a.recent.slice(0, 5).map(r => h("small", null, `${r.day} · ${hm(r.minutes)}`))));
  }
  async function loadGoal() {
    const [g, c] = await Promise.all([api("GET", "/api/me/goals"), api("GET", "/api/me/commission")]), me = g.me, bar = (pct, label) => h("div", { class: "goal-bar" }, h("div", { class: "goal-fill", "data-w": Math.min(100, pct || 0) }), h("span", null, label));
    const frame = bar(me?.visitsPct, me?.visitsTarget ? `${me.visits}/${me.visitsTarget} زيارة (${me.visitsPct}%)` : `${me?.visits || 0} زيارة هذا الشهر`);
    goal.replaceChildren(h("h3", null, `هدف الشهر ${g.month}`), frame, me?.revenueTarget ? bar(me.revenuePct, `${fmtMoney(me.revenue)}/${fmtMoney(me.revenueTarget)} إيراد`) : null, h("div", { class: "day-stats" }, h("div", null, h("small", null, "ترتيبك"), h("b", null, me ? `${me.rank} من ${g.team}` : "—")), h("div", null, h("small", null, `عمولة (${c.pct || 0}%)`), h("b", null, fmtMoney(c.commission)))), g.top.length > 0 && h("small", { class: "muted" }, "الأوائل: " + g.top.map(x => `${x.rank}) ${x.name} (${x.visits})`).join("  ")));
    goal.querySelectorAll(".goal-fill").forEach(el => { el.style.width = el.dataset.w + "%"; });
  }
  async function loadExp() {
    const l = await api("GET", "/api/me/expenses");
    exp.replaceChildren(h("div", { class: "ann-top" }, h("h3", null, "مصروفاتي"), h("button", { class: "btn sm gold", type: "button", onClick: () => expenseForm(loadExp) }, icon("plus", 15), "مصروف")), ...(l.length ? l.slice(0, 8).map(e => h("div", { class: "leave-row" }, h("div", { class: "leave-main" }, h("b", null, e.title), h("span", null, fmtMoney(e.amount)), h("small", null, `${e.category} · ${fmtDateTime(e.at)}${e.note ? ` — ${e.note}` : ""}`)), h("span", { class: `badge ${ST[e.status][1]}` }, ST[e.status][0]))) : [h("p", { class: "muted" }, "لا توجد مصروفات مسجلة")]));
  }
  box.replaceChildren(h("div", { class: "day-grid" }, att, goal, exp, ann));
   for (const f of [loadAtt, loadGoal, loadExp]) f().catch(e => toast(e.message, "err"));
  const annList = h("div", { class: "ann-list" }); ann.replaceChildren(h("h3", null, "الإعلانات"), annList); announcementsList(annList, user, { limit: 5 }).catch(() => {});
}

/* ───── الفريق الميداني (للإدارة): الخريطة + الحضور + الأهداف + المصروفات ───── */
export async function fieldPage(root, user, initial = "map") {
  const defs = [
    { id: "map", label: "الفنيون الآن", render: async b => {
      const l = await api("GET", "/api/tech-map");
      b.replaceChildren(h("div", { class: "leave-list" }, l.length ? l.map(t => h("div", { class: "leave-row" }, h("div", { class: "leave-main" }, h("b", null, t.name), h("span", { class: `badge ${t.onShift ? "green" : ""}` }, t.onShift ? "في الوردية" : "خارج الوردية"), h("small", null, `${t.openOrders} طلب مفتوح${t.updatedAt && t.onShift ? ` · آخر موقع ${fmtDateTime(t.updatedAt)}` : ""}`)), t.lat != null && t.onShift ? h("a", { class: "btn sm", href: mapLink(t.lat, t.lng), target: "_blank", rel: "noopener" }, icon("pin", 15), "على الخريطة") : h("small", { class: "muted" }, "الموقع غير متاح"))) : [empty("لا يوجد فنيون")]));
    } },
    { id: "att", label: "الحضور", render: async b => {
      const d = await api("GET", "/api/attendance");
      b.replaceChildren(h("div", { class: "stats" }, d.summary.map(s => statTile(s.name, `${s.days} يوم · ${hm(s.minutes)}`, "clock", "blue"))), h("div", { class: "table-wrap" }, h("table", { class: "tbl" }, h("thead", null, h("tr", null, ["الاسم", "اليوم", "حضور", "انصراف", "المدة", "موقع الحضور", "موقع الانصراف"].map(x => h("th", null, x)))), h("tbody", null, d.rows.map(r => h("tr", null, h("td", null, r.name), h("td", null, r.day), h("td", null, fmtDateTime(r.inAt)), h("td", null, r.outAt ? fmtDateTime(r.outAt) : "مفتوحة"), h("td", null, hm(r.minutes)), h("td", null, r.inLat != null ? h("a", { href: mapLink(r.inLat, r.inLng), target: "_blank", rel: "noopener" }, "عرض") : "—"), h("td", null, r.outLat != null ? h("a", { href: mapLink(r.outLat, r.outLng), target: "_blank", rel: "noopener" }, "عرض") : "—")))))));
    } },
    { id: "goals", label: "الأهداف والترتيب", render: async b => {
      const g = await api("GET", "/api/goals");
      b.replaceChildren(h("p", { class: "muted" }, `ترتيب الفنيين لشهر ${g.month}`), h("div", { class: "table-wrap" }, h("table", { class: "tbl" }, h("thead", null, h("tr", null, ["#", "الفني", "زيارات", "الهدف", "إيراد", "هدف الإيراد", ""].map(x => h("th", null, x)))), h("tbody", null, g.rows.map(r => h("tr", null, h("td", null, r.rank), h("td", null, r.name), h("td", null, `${r.visits}${r.visitsPct != null ? ` (${r.visitsPct}%)` : ""}`), h("td", null, r.visitsTarget || "—"), h("td", null, fmtMoney(r.revenue)), h("td", null, r.revenueTarget ? fmtMoney(r.revenueTarget) : "—"), h("td", null, h("button", { class: "btn sm", type: "button", onClick: () => { const v = h("input", { type: "number", min: 0, value: r.visitsTarget }), rv = h("input", { type: "number", min: 0, value: r.revenueTarget }); const m = modal({ title: `هدف ${r.name}`, subtitle: g.month, body: h("div", { class: "form-grid" }, field("عدد الزيارات", v), field("الإيراد", rv)), footer: h("button", { class: "btn gold", type: "button", onClick: async () => { try { await api("PUT", "/api/goals", { accountId: r.id, month: g.month, visits: v.value, revenue: rv.value }); toast("تم حفظ الهدف"); m.close(); fieldPage(root, user, "goals"); } catch (e) { toast(e.message, "err"); } } }, "حفظ") }); } }, "تحديد الهدف"))))))));
    } },
    { id: "zones", label: "نطاقات الحضور", render: async b => {
      const list = await api("GET", "/api/attendance/zones"), z2 = z => z ? `${z.label ? z.label + " · " : ""}${z.radius} م` : "مفتوح";
      const edit = (t, kind) => { const z = t[kind], mk = (v, im) => h("input", { class: "input", value: v ?? "", inputmode: im }), lab = mk(z?.label, "text"), la = mk(z?.lat, "decimal"), ln = mk(z?.lng, "decimal"), rd = mk(z?.radius ?? 150, "numeric"); let m;
        const here = h("button", { class: "btn ghost", type: "button", onClick: async () => { const p = await pos(); if (p.lat == null) return toast("تعذر تحديد الموقع", "err"); la.value = p.lat.toFixed(6); ln.value = p.lng.toFixed(6); } }, icon("pin", 16), "استخدم موقعي الحالي");
        const done = async fn => { try { await fn(); m.close(); toast("تم"); defs[3].render(b); } catch (er) { toast(er.message, "err"); } };
        m = modal({ title: `${kind === "in" ? "نطاق الحضور" : "نطاق الانصراف"} — ${t.name}`, body: h("div", { class: "form" }, field("الاسم (اختياري)", lab), field("خط العرض", la), field("خط الطول", ln), field("نصف القطر (متر)", rd), here),
          footer: [z && h("button", { class: "btn danger", type: "button", onClick: () => done(() => api("DELETE", `/api/attendance/zones?accountId=${t.id}&kind=${kind}`)) }, "إلغاء النطاق"), h("button", { class: "btn gold", type: "button", onClick: () => done(() => api("PUT", "/api/attendance/zones", { accountId: t.id, kind, label: lab.value, lat: la.value, lng: ln.value, radius: rd.value })) }, "حفظ")].filter(Boolean) }); };
      b.classList.add("card-body"); b.replaceChildren(h("p", { class: "muted" }, "حدّد لكل موظف نطاقًا للحضور ونطاقًا للانصراف (كل منهما اختياري). عند تحديده لا يُقبل التسجيل إلا من داخله."), h("div", { class: "table-wrap" }, h("table", { class: "tbl" }, h("thead", null, h("tr", null, ["الموظف", "نطاق الحضور", "نطاق الانصراف"].map(x => h("th", null, x)))), h("tbody", null, list.map(t => h("tr", null, h("td", null, t.name), ...["in", "out"].map(k => h("td", null, h("button", { class: "btn ghost sm", type: "button", onClick: () => edit(t, k) }, z2(t[k]))))))))));
    } },
  ];
  const tb = tabs(defs, initial);
  root.replaceChildren(wrap(pageHead("الفريق", "الفريق الميداني", "أماكن الفنيين، الحضور، والأهداف الشهرية"), tb));
}

/** إضافات نموذج البلاغ: تنبيه علامة العميل (VIP/محظور) + خانة "عاجل" */
export function orderFormExtras(f, isNew) {
  const cb = h("input", { type: "checkbox" }), lab = h("label", { class: "check urgent-check" }, cb, " 🔴 طلب عاجل (يظهر أولًا ويُنبّه الفني)"), slot = h("div", { class: "flag-slot" });
  const check = () => slot.replaceChildren(flagBanner(f.phone1.value));
  f.phone1.addEventListener("change", check);
  setTimeout(() => { (f.phone1.closest(".field") || f.phone1.parentElement)?.after(slot); if (isNew) (f.notes.closest(".field") || f.notes.parentElement)?.after(lab); check(); }, 60);
  return { after: async r => { if (cb.checked && r?.id) await api("POST", `/api/orders/${r.id}/urgent`, { urgent: true }).catch(() => {}); } };
}
