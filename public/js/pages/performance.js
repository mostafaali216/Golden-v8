import { h, api, icon, fmtNum, fmtDateTime, toast } from "../ui.js";

const hrsTxt = v => v == null ? "—" : v < 1 ? `${Math.round(v * 60)} د` : v < 48 ? `${v} س` : `${Math.round(v / 24 * 10) / 10} يوم`;
const bar = (pct, cls = "") => h("div", { class: `perf-bar ${cls}` }, h("i", { style: `width:${Math.max(2, Math.min(100, pct))}%` }));
const EV = { order_created: "إنشاء بلاغ", assigned: "توزيع", technician_received: "استلام الفني", visit_submitted: "تسجيل زيارة", status_changed: "تغيير حالة", order_updated: "تعديل بلاغ", approved: "اعتماد", rejected: "رفض" };

/** لوحة الأداء (SLA) وسجل النشاط */
export async function performance(root, user) {
  const state = { days: 30, tab: "sla" };
  const body = h("div", { class: "perf-body" });
  const tabs = h("div", { class: "perf-tabs" }), range = h("select", { class: "perf-range", "aria-label": "الفترة" }, [7, 30, 90, 180].map(d => h("option", { value: d, selected: d === 30 }, `آخر ${d} يوم`)));
  range.addEventListener("change", () => { state.days = Number(range.value); draw(); });
  const tabBtn = (id, label) => h("button", { class: `perf-tab ${state.tab === id ? "on" : ""}`, type: "button", onClick: () => { state.tab = id; paintTabs(); draw(); } }, label);
  const paintTabs = () => tabs.replaceChildren(tabBtn("sla", "الأداء والـSLA"), ...(user.role === "admin" ? [tabBtn("act", "سجل النشاط")] : []));
  async function draw() {
    body.replaceChildren(h("p", { class: "muted", style: "text-align:center;padding:30px" }, "جاري التحميل…"));
    try { body.replaceChildren(state.tab === "sla" ? await sla() : await activity()); } catch (e) { body.replaceChildren(h("p", { class: "form-error" }, e.message)); }
  }
  async function sla() {
    const d = await api("GET", `/api/sla?days=${state.days}`), maxDone = Math.max(1, ...d.technicians.map(t => t.completed)), maxB = Math.max(1, ...d.brands.map(b => b.total));
    const tile = (label, val, sub) => h("div", { class: "perf-tile" }, h("small", null, label), h("b", null, val), sub && h("em", null, sub));
    return h("div", { class: "perf-grid" },
      h("div", { class: "perf-tiles" }, tile("إجمالي البلاغات", fmtNum(d.total)), tile("المنجزة", fmtNum(d.completed), d.total ? `${Math.round(d.completed / d.total * 100)}%` : ""), tile("متوسط الوصول للفني", hrsTxt(d.avgOpenHours), "من التوزيع للاستلام"), tile("متوسط الإنجاز", hrsTxt(d.avgCloseHours), "من الإنشاء لأول زيارة")),
      h("section", { class: "perf-card" }, h("h3", null, "أداء الفنيين"), d.technicians.length ? h("div", { class: "perf-table" }, h("div", { class: "perf-row head" }, h("span", null, "الفني"), h("span", null, "المنجز"), h("span", null, "الإنجاز"), h("span", null, "استلام"), h("span", null, "إغلاق")), ...d.technicians.map(t => h("div", { class: "perf-row" }, h("span", null, h("b", null, t.name), bar(t.completed / maxDone * 100)), h("span", null, `${fmtNum(t.completed)}/${fmtNum(t.total)}`), h("span", null, `${t.rate}%`), h("span", null, hrsTxt(t.avgOpenHours)), h("span", null, hrsTxt(t.avgCloseHours))))) : h("p", { class: "muted" }, "لا بيانات في هذه الفترة")),
      h("section", { class: "perf-card" }, h("h3", null, "الماركات"), d.brands.length ? h("div", { class: "perf-table" }, h("div", { class: "perf-row head b3" }, h("span", null, "الماركة"), h("span", null, "البلاغات"), h("span", null, "متوسط الإغلاق")), ...d.brands.map(b => h("div", { class: "perf-row b3" }, h("span", null, h("b", null, b.brand), bar(b.total / maxB * 100, "alt")), h("span", null, `${fmtNum(b.completed)}/${fmtNum(b.total)}`), h("span", null, hrsTxt(b.avgCloseHours))))) : h("p", { class: "muted" }, "لا بيانات")));
  }
  async function activity() {
    const d = await api("GET", "/api/activity?limit=120");
    return h("section", { class: "perf-card" }, h("h3", null, "آخر النشاطات"), h("div", { class: "perf-feed" }, ...d.items.map(x => h("div", { class: "perf-ev" }, h("span", { class: `perf-dot ${x.kind}` }, icon(x.kind === "order" ? "orders" : "finance", 14)), h("div", null, h("b", null, `${x.actor || "النظام"} · ${x.kind === "order" ? (EV[x.type] || x.type) : x.type}`), h("small", null, [x.order_number ? `بلاغ #${x.order_number}` : "", x.details].filter(Boolean).join(" — "))), h("time", null, fmtDateTime(x.created_at))))));
  }
  paintTabs();
  root.replaceChildren(h("div", { class: "page perf-wrap" }, h("div", { class: "page-head" }, h("div", null, h("span", { class: "eyebrow" }, "الإدارة"), h("h2", null, "الأداء والنشاط")), range), tabs, body));
  draw();
}
