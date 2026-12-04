/* أرشيف الزيارات — شبكة قابلة للتصفية مع معاينة جانبية للزيارة المحددة */
import { h, icon, api, toast, downloadApi, fmtDate, fmtDateTime, fmtNum, fmtMoney, statusBadge, empty, skeleton, split, paneHead, kv, pill, pageHead, fileGrid, hasPerm } from "../dk.js";
import { orderNo } from "../orderno.js";
import { openOrder, deviceDatesLine } from "./orders.js";

const STATUSES = [["", "كل الحالات المنتهية"], ["completed", "تمت بنجاح"], ["not_completed", "لم تكتمل"], ["cancelled", "ملغاة"]];
export async function archive(root, user, params = {}) {
  const okDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v || "") ? v : "";
  const st = { search: "", status: STATUSES.some(([v]) => v === params.status) ? params.status : "", technician: /^\d+$/.test(params.tech || "") ? params.tech : "", from: okDate(params.from), to: okDate(params.to), repeat: false, offset: 0, limit: 50 };
  const S = split({ paneW: 440 }); let items = [], seq = 0;
  const mk = (type, ph) => h("input", { type, placeholder: ph || "", "aria-label": ph || type });
  const search = mk("search", "بحث: الاسم / الهاتف / السيريال / رقم الزيارة العام / التقرير");
  const status = h("select", { "aria-label": "الحالة" }, STATUSES.map(([v, l]) => h("option", { value: v }, l))), tech = h("select", { "aria-label": "الفني" }, h("option", { value: "" }, "كل الفنيين"));
  const from = mk("date"), to = mk("date"), rep = h("input", { type: "checkbox" }); status.value = st.status; from.value = st.from; to.value = st.to;
  api("GET", "/api/accounts").then(l => { l.filter(a => a.role === "technician").forEach(a => tech.append(h("option", { value: a.id }, a.displayName))); tech.value = st.technician; }).catch(() => {});
  const qs = paged => { const p = new URLSearchParams(); for (const k of ["search", "status", "technician", "from", "to"]) if (st[k]) p.set(k, st[k]); if (st.repeat) p.set("repeat", "1"); if (paged) { p.set("limit", st.limit); p.set("offset", st.offset); } return p.toString(); };
  let timer; const reload = () => { st.offset = 0; load(); };
  search.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => { st.search = search.value.trim(); reload(); }, 280); });
  status.addEventListener("change", () => { st.status = status.value; reload(); }); tech.addEventListener("change", () => { st.technician = tech.value; reload(); }); from.addEventListener("change", () => { st.from = from.value; reload(); }); to.addEventListener("change", () => { st.to = to.value; reload(); }); rep.addEventListener("change", () => { st.repeat = rep.checked; reload(); });
  const csv = h("button", { class: "dk-btn", type: "button", onClick: async e => { const b = e.currentTarget; b.disabled = true; try { await downloadApi(`/api/archive.csv?${qs(false)}`, "golden-archive.csv"); } catch (x) { toast(x.message, "err"); } b.disabled = false; } }, icon("box", 15), "تصدير CSV");
  const box = h("div", { class: "dk-gridbox" }), pager = h("div", { class: "dk-pager" });
  S.list.append(h("div", { class: "dk-filterbar" }, h("div", { class: "dk-search" }, icon("search", 15), search), status, tech, h("label", { class: "dk-datef" }, h("small", null, "من"), from), h("label", { class: "dk-datef" }, h("small", null, "إلى"), to), h("label", { class: "dk-chk" }, rep, "المكررة فقط")), box, pager);

  function preview(v) {
    S.list.querySelectorAll("tr.open").forEach(r => r.classList.remove("open")); S.list.querySelector(`tr[data-id="${v.visitId}"]`)?.classList.add("open");
    S.openPane(h("div", { class: "dk-pane-in" }, paneHead(v.customerName, `بلاغ #${orderNo(v)} · زيارة ${v.visitNumber || v.visitId}`, () => { S.closePane(); S.list.querySelectorAll("tr.open").forEach(r => r.classList.remove("open")); }),
      h("div", { class: "dk-pane-body" }, h("div", { class: "dk-lead" }, statusBadge(v.status, v.statusLabel), v.isRepeat && pill("مكررة", "red"), h("span", { class: "dk-grow" }), h("button", { type: "button", class: "dk-btn gold sm", onClick: () => openOrder(v.orderId, user, load) }, "فتح البلاغ كاملًا")),
        h("div", { class: "dk-kvs" }, kv("التاريخ", fmtDateTime(v.submittedAt)), kv("الفني", v.technicianName), kv("الهاتف", v.phone1), kv("الجهاز", [v.productType, v.brand, v.model].filter(Boolean).join(" · ")), kv("رقم الشركة الأم", v.globalVisitNumber), kv("السيريال", v.serialNumber), kv("التقييم", v.rating ? `${v.rating} / 5` : ""), kv("المحصّل", v.customerCharge ? fmtMoney(v.customerCharge) : "")),
        deviceDatesLine(v, user, load), v.report && h("div", { class: "rv-report" }, h("small", null, "التقرير"), h("p", null, v.report)), v.files?.length > 0 && fileGrid(v.files))));
  }
  async function load() {
    const my = ++seq; box.replaceChildren(skeleton(9));
    try {
      const r = await api("GET", `/api/archive?${qs(true)}`); if (my !== seq) return; items = r.items;
      if (!items.length) { box.replaceChildren(empty("لا توجد زيارات مطابقة", "غيّر التصفية أو وسّع الفترة الزمنية")); pager.replaceChildren(); return; }
      box.replaceChildren(h("div", { class: "dk-gridwrap" }, h("table", { class: "dk-grid" }, h("thead", null, h("tr", null, ["البلاغ / الزيارة", "الشركة الأم", "التاريخ", "العميل", "الجهاز", "الفني", "الحالة", "التقييم", "المحصّل"].map(t => h("th", null, t)))),
        h("tbody", null, items.map(v => h("tr", { "data-id": v.visitId, tabindex: 0, onClick: () => preview(v), onDblclick: () => openOrder(v.orderId, user, load), onKeydown: e => { if (e.key === "Enter") preview(v); } },
          h("td", { class: "num" }, `#${orderNo(v)} · ${v.visitNumber || v.visitId}`), h("td", { class: "num" }, v.globalVisitNumber || h("span", { class: "dim" }, "—")), h("td", { class: "num" }, fmtDate(v.submittedAt)), h("td", { class: "cust" }, h("b", null, v.customerName), h("small", { class: "num" }, v.phone1 || "")),
          h("td", null, h("b", null, v.productType || "—"), h("small", null, [v.brand, v.model].filter(Boolean).join(" "))), h("td", null, v.technicianName), h("td", null, statusBadge(v.status, v.statusLabel), v.isRepeat && pill("مكررة", "red")), h("td", { class: "num" }, v.rating ? `${v.rating} / 5` : "—"), h("td", { class: "num" }, v.customerCharge ? fmtMoney(v.customerCharge) : "—")))))));
      const pages = Math.ceil(r.total / st.limit), cur = Math.floor(st.offset / st.limit) + 1;
      pager.replaceChildren(h("span", null, `${fmtNum(r.total)} زيارة في الأرشيف`), h("span", { class: "dk-grow" }), pages > 1 && h("div", { class: "dk-pg" }, h("button", { type: "button", class: "dk-btn sm", disabled: cur <= 1, onClick: () => { st.offset -= st.limit; load(); } }, "السابق"), h("span", { class: "num" }, `${fmtNum(cur)} / ${fmtNum(pages)}`), h("button", { type: "button", class: "dk-btn sm", disabled: cur >= pages, onClick: () => { st.offset += st.limit; load(); } }, "التالي")));
    } catch (e) { if (my === seq) box.replaceChildren(h("div", { class: "form-error" }, e.message)); }
  }
  root.replaceChildren(h("div", { class: "dk-page full" }, pageHead("السجل الكامل", "أرشيف الزيارات المنتهية", "كل الزيارات المنتهية والملغاة محفوظة هنا — اضغط زيارة لمعاينتها، ودبل-كليك لفتح البلاغ", csv), S.el));
  await load();
}
