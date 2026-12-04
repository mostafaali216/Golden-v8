import { h, api, modal, toast, empty, pageHead, tabs, confirmBox, fmtDateTime, fmtNum } from "../ui.js";

const wrap = (...k) => h("div", { class: "dk-page gk-page" }, ...k);
const DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const addDays = (iso, n) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);

/** قاعدة العملاء */
export async function customersPage(root) {
  const qin = h("input", { type: "search", placeholder: "اسم / هاتف / عنوان…" }), list = h("div", { class: "leave-list" });
  async function load() {
    const { customers } = await api("GET", `/api/customers${qin.value.trim() ? `?q=${encodeURIComponent(qin.value.trim())}` : ""}`);
    list.replaceChildren(...(customers.length ? customers.map(c => h("button", { type: "button", class: "leave-row doc-card", onClick: () => open(c) }, h("div", { class: "leave-main" }, h("b", null, c.name), h("span", { dir: "ltr", style: "text-align:end" }, c.phone), c.address && h("small", { class: "muted" }, c.address)), h("span", { class: "badge gold" }, `${fmtNum(c.orders)} طلب`))) : [empty("لا يوجد عملاء")]));
  }
  async function open(c) {
    const { orders } = await api("GET", `/api/customers/orders?phone=${encodeURIComponent(c.phone)}`);
    modal({ title: c.name, subtitle: c.phone, body: h("div", { class: "leave-list" }, orders.map(o => h("div", { class: "leave-row" }, h("div", { class: "leave-main" }, h("b", null, `بلاغ #${o.id} — ${o.statusLabel}`), h("span", null, [o.productType, o.brand, o.model].filter(Boolean).join(" · ")), h("small", { class: "muted" }, `${fmtDateTime(o.createdAt)}${o.serial ? ` • ${o.serial}` : ""}`))))), footer: [h("a", { class: "btn gold", href: `https://wa.me/${String(c.phone).replace(/\D/g, "").replace(/^0/, "20")}`, target: "_blank", rel: "noopener" }, "واتساب")] });
  }
  let t; qin.addEventListener("input", () => { clearTimeout(t); t = setTimeout(load, 300); });
  root.replaceChildren(wrap(pageHead("العملاء", "قاعدة العملاء", "كل عميل بتاريخ بلاغاته وأجهزته"), h("div", { class: "toolbar" }, qin), list)); await load();
}

/** الجدول الأسبوعي + اقتراح الفني */
export async function schedulePage(root, user) {
  let from = new Date().toISOString().slice(0, 10); const body = h("div");
  async function load() {
    const d = await api("GET", `/api/schedule?from=${from}`), days = Array.from({ length: 7 }, (_, i) => addDays(d.from, i));
    const cell = (t, day) => { const os = d.orders.filter(o => o.techId === t.id && o.day === day), lv = d.leaves.find(l => l.techId === t.id && l.from <= day && l.to >= day); return h("td", { class: lv ? "sch-leave" : "" }, lv && h("small", null, lv.type === "mission" ? "مأمورية" : "إجازة"), os.map(o => h("span", { class: "sch-chip", title: o.customer }, `#${o.id} ${String(o.customer).split(" ")[0]}`))); };
    const un = d.unassigned.length ? h("section", { class: "card" }, h("h3", null, `بلاغات غير مُسندة (${fmtNum(d.unassigned.length)})`), h("div", { class: "leave-list" }, d.unassigned.map(o => h("div", { class: "leave-row" }, h("div", { class: "leave-main" }, h("b", null, `#${o.id} ${o.customer}`), h("small", { class: "muted" }, [o.device, o.address].filter(Boolean).join(" • "))), h("button", { class: "btn small gold", type: "button", onClick: () => suggest(o) }, "اقتراح فني"))))) : null;
    body.replaceChildren(h("div", { class: "toolbar" }, h("button", { class: "btn", type: "button", onClick: () => { from = addDays(from, -7); load(); } }, "‹ الأسبوع السابق"), h("b", null, `${d.from} → ${d.to}`), h("button", { class: "btn", type: "button", onClick: () => { from = addDays(from, 7); load(); } }, "الأسبوع التالي ›"), h("button", { class: "btn", type: "button", onClick: () => { from = new Date().toISOString().slice(0, 10); load(); } }, "اليوم")),
      h("div", { class: "table-wrap" }, h("table", { class: "tbl sch" }, h("thead", null, h("tr", null, h("th", null, "الفني"), days.map(x => h("th", null, DAYS[new Date(x + "T00:00:00Z").getUTCDay()], h("small", null, x.slice(5)))))), h("tbody", null, d.technicians.map(t => h("tr", null, h("td", null, h("b", null, t.name)), days.map(x => cell(t, x))))))), un);
  }
  async function suggest(o) {
    const s = await api("GET", `/api/orders/${o.id}/suggest`);
    const m = modal({ title: `اقتراح فني للبلاغ #${o.id}`, subtitle: `يوم ${s.day}`, body: h("div", { class: "leave-list" }, s.suggestions.map((t, i) => h("div", { class: "leave-row" }, h("div", { class: "leave-main" }, h("b", null, `${i === 0 ? "⭐ " : ""}${t.name}`), h("small", { class: "muted" }, t.onLeave ? "في إجازة/مأمورية" : `${fmtNum(t.sameDay)} في نفس اليوم • ${fmtNum(t.open)} مفتوح${t.nearArea ? " • اشتغل في نفس المنطقة" : ""}`)), h("button", { class: "btn small gold", type: "button", disabled: t.onLeave, onClick: async () => { try { await api("POST", `/api/orders/${o.id}/assign`, { technicianId: t.id }); m.close(); toast("تم الإسناد"); load(); } catch (e) { toast(e.message, "err"); } } }, "إسناد")))) });
  }
  root.replaceChildren(wrap(pageHead("التشغيل", "الجدول الأسبوعي", "توزيع البلاغات على الفنيين مع الإجازات واقتراح الأنسب"), body)); await load();
}

/** سلة المحذوفات (للمدير) */
export async function recyclePage(root) {
  const box = h("div");
  async function load() {
    const { items } = await api("GET", "/api/recycle");
    box.replaceChildren(items.length ? h("div", { class: "leave-list" }, items.map(i => h("div", { class: "leave-row" }, h("div", { class: "leave-main" }, h("b", null, i.title || `#${i.refId}`), h("small", { class: "muted" }, `حُذف ${fmtDateTime(i.deletedAt)}${i.by ? ` بواسطة ${i.by}` : ""}`)), h("button", { class: "btn small gold", type: "button", onClick: async () => { try { await api("POST", `/api/recycle/${i.id}/restore`); toast("تمت الاستعادة"); load(); } catch (e) { toast(e.message, "err"); } } }, "استعادة"), h("button", { class: "btn small danger", type: "button", onClick: async () => { if (await confirmBox("حذف نهائي؟", { danger: true, okText: "حذف" })) { await api("DELETE", `/api/recycle/${i.id}`); load(); } } }, "حذف نهائي")))) : empty("السلة فارغة", "البلاغات المحذوفة تظهر هنا ويمكن استعادتها"));
  }
  root.replaceChildren(wrap(pageHead("النظام", "سلة المحذوفات", "استعادة البلاغات المحذوفة بزياراتها"), box)); await load();
}

/** الجلسات النشطة (داخل «حسابي») */
export function sessionsSection() {
  const box = h("section", { class: "twofa-section" });
  async function render() {
    try {
      const { sessions } = await api("GET", "/api/auth/sessions");
      box.replaceChildren(h("h3", null, "الأجهزة المسجّل دخولها"), h("div", { class: "leave-list" }, sessions.map(s => h("div", { class: "leave-row" }, h("div", { class: "leave-main" }, h("b", null, s.current ? "هذا الجهاز" : (s.device || "جهاز")), h("small", { class: "muted" }, `${s.ip || ""} • ${fmtDateTime(s.createdAt)}`)), !s.current && h("button", { class: "btn small danger", type: "button", onClick: async () => { await api("DELETE", `/api/auth/sessions/${s.id}`); render(); } }, "إنهاء")))),
        sessions.length > 1 && h("button", { class: "btn", type: "button", onClick: async () => { await api("POST", "/api/auth/logout-others"); toast("تم إنهاء باقي الجلسات"); render(); } }, "تسجيل الخروج من كل الأجهزة الأخرى"));
    } catch { box.replaceChildren(); }
  }
  render(); return box;
}
