/* أرشيف الزيارات — خط زمني مجمّع بالأيام + فلاتر بورقة سفلية */
import { hasPerm } from "../ui.js";
import { orderNo } from "../orderno.js";
import { openOrder } from "./orders.js";
import { downloadApi, h, gi, api, openSheet, btn, field, empty, skel, searchBox, stagger, shortDate, statusPill, pill, techs, money, fmtNum, page, toast } from "../gk.js";

const STATUSES = [["", "كل الحالات المنتهية"], ["completed", "تمت بنجاح"], ["not_completed", "لم تكتمل"], ["cancelled", "ملغاة"]];
export async function archive(root, user, params = {}) {
  const okDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v || "") ? v : "";
  const st = { search: "", status: STATUSES.some(([v]) => v === params.status) ? params.status : "", technician: /^\d+$/.test(params.tech || "") ? params.tech : "", from: okDate(params.from), to: okDate(params.to), repeat: false, offset: 0, limit: 30 };
  let techList = [], items = [], total = 0;
  const feed = h("div", { class: "gk-timeline" }), more = h("div", { class: "gk-more" }), chipsBox = h("div", { class: "gk-active-filters" });
  const qs = paged => { const p = new URLSearchParams(); for (const k of ["search", "status", "technician", "from", "to"]) if (st[k]) p.set(k, st[k]); if (st.repeat) p.set("repeat", "1"); if (paged) { p.set("limit", st.limit); p.set("offset", st.offset); } return p.toString(); };
  const csv = h("button", { class: "gk-icon-link", type: "button", "aria-label": "تصدير CSV", onClick: () => downloadApi(`/api/archive.csv?${qs(false)}`, "archive.csv") }, gi("download", 22));

  function active() {
    const a = []; if (st.status) a.push(STATUSES.find(x => x[0] === st.status)[1]); if (st.technician) a.push(techList.find(t => String(t.id) === st.technician)?.displayName || "فني"); if (st.from) a.push(`من ${st.from}`); if (st.to) a.push(`إلى ${st.to}`); if (st.repeat) a.push("مكررة");
    chipsBox.replaceChildren(...a.map(t => pill(t, "gold")));
  }
  function filters() {
    const status = h("select", null, STATUSES.map(([v, l]) => h("option", { value: v, selected: v === st.status }, l))), tech = h("select", null, h("option", { value: "" }, "كل الفنيين"), techList.map(a => h("option", { value: a.id, selected: String(a.id) === st.technician }, a.displayName))), from = h("input", { type: "date", value: st.from }), to = h("input", { type: "date", value: st.to }), rep = h("input", { type: "checkbox", checked: st.repeat });
    const s = openSheet({ title: "تصفية الأرشيف", body: h("div", { class: "gk-form" }, field("الحالة", status), field("الفني", tech), field("من", from), field("إلى", to), h("label", { class: "gk-line" }, rep, "المكررة فقط")),
      footer: [btn("مسح", "ghost", () => { Object.assign(st, { status: "", technician: "", from: "", to: "", repeat: false }); s.close(); reload(); }), btn("تطبيق", "gold", () => { Object.assign(st, { status: status.value, technician: tech.value, from: from.value, to: to.value, repeat: rep.checked }); s.close(); reload(); }, "check")] });
  }
  function draw(fresh) {
    if (!items.length) { feed.replaceChildren(empty("لا توجد زيارات مطابقة", "غيّر التصفية أو وسّع الفترة الزمنية", "archive")); more.replaceChildren(); return; }
    const days = new Map(); items.forEach(v => { const k = String(v.submittedAt || "").slice(0, 10); (days.get(k) || days.set(k, []).get(k)).push(v); });
    feed.replaceChildren(...[...days].map(([d, vs]) => h("section", { class: "gk-day" }, h("h5", null, shortDate(d)), vs.map(v => h("button", { class: "gk-tl-card", type: "button", onClick: () => openOrder(v.orderId, user, reload) },
      h("div", { class: "gk-tl-top" }, h("b", null, v.customerName), statusPill(v.status, v.statusLabel)),
      h("small", null, `بلاغ #${orderNo(v)} · زيارة ${v.visitNumber || v.visitId}${v.globalVisitNumber ? " · الشركة الأم: " + v.globalVisitNumber : ""}`),
      h("div", { class: "gk-tl-meta" }, h("span", null, gi("user", 14), v.technicianName), v.productType && h("span", null, v.productType), v.rating && h("span", { class: "star" }, gi("star", 14), `${v.rating}/5`), v.customerCharge ? h("span", null, gi("cash", 14), money(v.customerCharge)) : null, v.isRepeat && pill("مكررة", "red")))))));
    if (fresh) stagger(feed, ".gk-tl-card");
    more.replaceChildren(items.length < total ? btn(`تحميل المزيد (${fmtNum(total - items.length)})`, "ghost", async e => { e.currentTarget.disabled = true; st.offset += st.limit; try { const r = await api("GET", `/api/archive?${qs(true)}`); items = items.concat(r.items); total = r.total; draw(false); } catch (x) { toast(x.message, "err"); } }) : h("small", { class: "gk-total" }, `${fmtNum(total)} زيارة في الأرشيف`));
  }
  async function reload() { st.offset = 0; active(); feed.replaceChildren(skel(5)); more.replaceChildren(); try { const r = await api("GET", `/api/archive?${qs(true)}`); items = r.items; total = r.total; draw(true); } catch (e) { feed.replaceChildren(h("div", { class: "gk-err" }, e.message)); } }
  root.replaceChildren(page(h("div", { class: "gk-sticky" }, h("div", { class: "gk-search-row" }, searchBox("بحث بالاسم أو الهاتف أو السيريال أو التقرير", v => { st.search = v; reload(); }), h("button", { class: "gk-icon-link", type: "button", "aria-label": "تصفية", onClick: filters }, gi("filter", 22)), csv), chipsBox), feed, more));
  api("GET", "/api/accounts").then(l => { techList = l.filter(a => a.role === "technician"); active(); }).catch(() => {});
  await reload();
}
