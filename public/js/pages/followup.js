import { h, icon, api, toast, modal, field, fmtDateTime, statusBadge, empty, skeleton, hasPerm, fileGrid } from "../ui.js";
import { orderNo } from "../orderno.js";
import { openComplaintForm } from "./extras.js";

export async function followup(root, user) {
  let status = "pending_followup";
  const grid = h("div"), tabs = [["pending_followup", "بانتظار الاعتماد"], ["completed", "معتمدة"], ["cancelled", "ملغاة"], ["postponed", "مؤجلة"], ["needs_parts", "قطع غيار"]];
  const chips = h("div", { class: "chips" }, tabs.map(([v, l]) => h("button", { class: `chip ${v === status ? "on" : ""}`, onClick: e => { status = v; chips.querySelectorAll(".chip").forEach(c => c.classList.toggle("on", c === e.currentTarget)); load(); } }, l)));

  function decide(item, kind) {
    const title = { approve: "اعتماد الزيارة", cancel: "إلغاء الزيارة", return: "إعادة للفني" }[kind];
    const txt = h("textarea", { placeholder: kind === "approve" ? "ملاحظتك على الزيارة (مطلوبة)" : "اكتب السبب بوضوح (مطلوب)" }), err = h("div", { class: "form-error", hidden: true });
    const go = h("button", { class: `btn ${kind === "approve" ? "gold" : "danger"}`, onClick: async () => { go.disabled = true; err.hidden = true; try { await api("POST", `/api/visits/${item.visitId}/${kind}`, { comment: txt.value }); toast("تم الحفظ"); m.close(); load(); window.dispatchEvent(new Event("golden:badges")); } catch (e) { err.textContent = e.message; err.hidden = false; go.disabled = false; } } }, title);
    const m = modal({ title, subtitle: `${item.customerName} · بلاغ #${orderNo(item)}`, body: h("div", { class: "form-grid" }, err, field("التعليق", txt, { wide: true })), footer: [h("button", { class: "btn ghost", onClick: () => m.close() }, "رجوع"), go] });
    txt.focus();
  }
  async function load() {
    grid.replaceChildren(skeleton());
    try {
      const items = await api("GET", `/api/followup?status=${status}`);
      if (!items.length) return grid.replaceChildren(empty("لا توجد زيارات هنا", status === "pending_followup" ? "كل الزيارات تم اعتمادها. أحسنت!" : ""));
      grid.replaceChildren(h("div", { class: "fu-grid" }, items.map(i => h("article", { class: "card fu-card" },
        h("header", null, h("div", null, h("b", { style: "font-size:16px;color:var(--navy-800)" }, i.customerName), h("small", { class: "muted num", style: "display:block" }, `بلاغ #${orderNo(i)}${i.globalVisitNumber ? ` · الشركة الأم: ${i.globalVisitNumber}` : ""} · ${i.phone1 || ""}`)), h("div", { style: "text-align:end" }, statusBadge(i.visitStatus, i.statusLabel), i.isRepeat && h("div", { style: "margin-top:4px" }, h("span", { class: "badge red" }, "زيارة مكررة")))),
        h("div", { class: "kv" }, h("div", null, h("small", null, "الفني"), h("b", null, i.technicianName)), h("div", null, h("small", null, "وقت الإغلاق"), h("b", null, fmtDateTime(i.submittedAt))), h("div", null, h("small", null, "الجهاز"), h("b", null, [i.productType, i.brand, i.model].filter(Boolean).join(" · ") || "—")), h("div", null, h("small", null, "السيريال"), h("b", null, i.serialNumber || "—"))),
        h("div", { class: "report" }, i.report || i.postponeReason || "بدون تقرير"),
        i.files.length > 0 && fileGrid(i.files),
        hasPerm(user, "complaint_create") && h("div", { class: "actions", style: "margin-top:8px" }, h("button", { class: "btn sm", onClick: () => openComplaintForm(i.orderId, () => { window.dispatchEvent(new Event("golden:badges")); }, i.orderNumber, i.visitId) }, "تسجيل شكوى على هذه الزيارة")),
        i.visitStatus === "pending_followup" && h("div", { class: "fu-actions" }, h("div", { class: "row" }, h("button", { class: "btn gold", onClick: () => decide(i, "approve") }, icon("check", 16), "اعتماد"), h("button", { class: "btn", onClick: () => decide(i, "return") }, "إعادة للفني"), h("button", { class: "btn danger", onClick: () => decide(i, "cancel") }, "إلغاء")))))));
    } catch (e) { grid.replaceChildren(h("div", { class: "form-error" }, e.message)); }
  }
  root.replaceChildren(h("div", { class: "page" }, h("div", { class: "page-head" }, h("div", null, h("span", { class: "eyebrow" }, "مراجعة الجودة"), h("h2", null, "المتابعة والاعتماد"), h("p", null, "راجع تقرير الفني وصور الزيارة قبل الاعتماد النهائي."))), h("div", { style: "margin-bottom:16px" }, chips), grid));
  load();
}
