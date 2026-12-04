import { h, icon, api, toast, downloadApi, fmtDate, fmtNum, fmtMoney, statusBadge, empty, skeleton, dataTable, pageHead } from "../ui.js";
import { orderNo } from "../orderno.js";
import { openOrder } from "./orders.js";

const STATUSES = [["", "كل الحالات المنتهية"], ["completed", "تمت بنجاح"], ["not_completed", "لم تكتمل"], ["cancelled", "ملغاة"]];

/** أرشيف الزيارات المنتهية: بحث وتصفية وتصدير والرجوع لأي زيارة قديمة */
export async function archive(root, user, params = {}) {
  const okDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v || "") ? v : "";
  const st = { search: "", status: STATUSES.some(([v]) => v === params.status) ? params.status : "", technician: /^\d+$/.test(params.tech || "") ? params.tech : "", from: okDate(params.from), to: okDate(params.to), repeat: false, offset: 0, limit: 50 };
  const box = h("div"), mk = (type, ph) => h("input", { type, placeholder: ph || "", "aria-label": ph || type });
  const search = mk("search", "بحث بالاسم أو الهاتف أو السيريال أو رقم الزيارة العام أو التقرير");
  const status = h("select", { "aria-label": "الحالة" }, STATUSES.map(([v, l]) => h("option", { value: v }, l)));
  const tech = h("select", { "aria-label": "الفني" }, h("option", { value: "" }, "كل الفنيين"));
  const from = mk("date"), to = mk("date"), rep = h("input", { type: "checkbox" });
  status.value = st.status; from.value = st.from; to.value = st.to;
  const csv = h("button", { class: "btn", type: "button", onClick: async e => { const _btn = e.currentTarget; _btn.disabled = true; try { await downloadApi(`/api/archive.csv?${qs(false)}`, "golden-archive.csv"); } catch (x) { toast(x.message, "err"); } _btn.disabled = false; } }, icon("box", 16), "تصدير CSV");
  api("GET", "/api/accounts").then(l => { l.filter(a => a.role === "technician").forEach(a => tech.append(h("option", { value: a.id }, a.displayName))); tech.value = st.technician; }).catch(() => {});
  const qs = (paged) => { const p = new URLSearchParams(); for (const k of ["search", "status", "technician", "from", "to"]) if (st[k]) p.set(k, st[k]); if (st.repeat) p.set("repeat", "1"); if (paged) { p.set("limit", st.limit); p.set("offset", st.offset); } return p.toString(); };
  let timer; const reload = (reset = true) => { if (reset) st.offset = 0; load(); };
  search.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => { st.search = search.value.trim(); reload(); }, 300); });
  status.addEventListener("change", () => { st.status = status.value; reload(); }); tech.addEventListener("change", () => { st.technician = tech.value; reload(); });
  from.addEventListener("change", () => { st.from = from.value; reload(); }); to.addEventListener("change", () => { st.to = to.value; reload(); }); rep.addEventListener("change", () => { st.repeat = rep.checked; reload(); });

  async function load() {
    box.replaceChildren(skeleton());
    try {
      const { total, items } = await api("GET", `/api/archive?${qs(true)}`);
      if (!items.length) return box.replaceChildren(empty("لا توجد زيارات مطابقة", "غيّر التصفية أو وسّع الفترة الزمنية"));
      const rows = items.map(v => h("tr", { tabindex: 0, onClick: () => openOrder(v.orderId, user, load), onKeydown: e => { if (e.key === "Enter") openOrder(v.orderId, user, load); } },
        h("td", { class: "num" }, `بلاغ #${orderNo(v)} · زيارة ${v.visitNumber || v.visitId}`), h("td", { class:"num" },v.globalVisitNumber||"—"),h("td", null, fmtDate(v.submittedAt)),
        h("td", null, h("b", null, v.customerName), h("small", { class: "num" }, v.phone1 || "")),
        h("td", null, h("b", null, v.productType || "—"), h("small", null, [v.brand, v.model].filter(Boolean).join(" "))),
        h("td", null, v.technicianName), h("td", null, statusBadge(v.status, v.statusLabel), v.isRepeat && h("span", { class: "badge red", style: "margin-inline-start:6px" }, "مكررة")),
        h("td", { class: "num" }, v.rating ? `${v.rating} / 5` : "—"), h("td", { class: "num" }, v.customerCharge ? fmtMoney(v.customerCharge) : "—")));
      const pages = Math.ceil(total / st.limit), cur = Math.floor(st.offset / st.limit) + 1;
      box.replaceChildren(dataTable(["البلاغ / الزيارة", "رقم الشركة الأم", "التاريخ", "العميل", "الجهاز", "الفني", "الحالة", "التقييم", "المحصّل"], rows),
        h("div", { class: "pager" }, h("span", null, `${fmtNum(total)} زيارة في الأرشيف`), pages > 1 && h("div", { class: "actions" },
          h("button", { class: "btn sm", disabled: cur <= 1, onClick: () => { st.offset -= st.limit; load(); } }, "السابق"), h("span", { style: "align-self:center" }, `${fmtNum(cur)} / ${fmtNum(pages)}`),
          h("button", { class: "btn sm", disabled: cur >= pages, onClick: () => { st.offset += st.limit; load(); } }, "التالي"))));
    } catch (e) { box.replaceChildren(h("div", { class: "card-body" }, h("div", { class: "form-error" }, e.message))); }
  }
  root.replaceChildren(h("div", { class: "page" },
    pageHead("السجل الكامل", "أرشيف الزيارات المنتهية", "كل الزيارات المنتهية والملغاة محفوظة هنا. افتح أي زيارة قديمة لترى التقرير والصور والمتابعة.", csv),
    h("section", { class: "card" },
      h("div", { class: "toolbar wrap" }, h("div", { class: "search" }, icon("search", 17), search), status, tech, h("label", { class: "inline" }, "من", from), h("label", { class: "inline" }, "إلى", to), h("label", { class: "check" }, rep, "المكررة فقط")),
      box)));
  load();
}
