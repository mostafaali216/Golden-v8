/* المتابعة والاعتماد — طابور مراجعة مقسوم: قائمة يمين وتقرير الزيارة يسار، اعتماد/إعادة/إلغاء بالكيبورد (A / R / X) */
import { h, icon, api, toast, modal, field, fmtDateTime, statusBadge, empty, skeleton, hasPerm, fileGrid, split, seg, pill, kv, pageHead, pageKeys, kk } from "../dk.js";
import { orderNo } from "../orderno.js";
import { openComplaintForm } from "./extras.js";
import { deviceDatesLine } from "./orders.js";

const TABS = [["pending_followup", "بانتظار الاعتماد"], ["completed", "معتمدة"], ["cancelled", "ملغاة"], ["postponed", "مؤجلة"], ["needs_parts", "قطع غيار"]];
export async function followup(root, user) {
  let status = "pending_followup", items = [], cur = null, seq = 0;
  const S = split({ paneW: 0 }); S.el.classList.add("review-split", "has-pane");
  const list = h("div", { class: "rv-list" }), detail = h("div", { class: "rv-detail" });
  S.list.replaceChildren(h("div", { class: "rv-tabs" }, seg(TABS, status, v => { status = v; cur = null; load(); })), list); S.pane.replaceChildren(detail);

  function decide(item, kind) {
    const title = { approve: "اعتماد الزيارة", cancel: "إلغاء الزيارة", return: "إعادة للفني" }[kind];
    const txt = h("textarea", { placeholder: kind === "approve" ? "ملاحظتك على الزيارة (مطلوبة)" : "اكتب السبب بوضوح (مطلوب)", rows: 4 }), err = h("div", { class: "form-error", hidden: true });
    const go = h("button", { class: `dk-btn ${kind === "approve" ? "gold" : "danger"}`, type: "button", onClick: async () => { go.disabled = true; err.hidden = true; try { await api("POST", `/api/visits/${item.visitId}/${kind}`, { comment: txt.value }); toast("تم الحفظ"); m.close(); const i = items.findIndex(x => x.visitId === item.visitId); cur = items[i + 1]?.visitId || items[i - 1]?.visitId || null; load(); window.dispatchEvent(new Event("golden:badges")); } catch (e) { err.textContent = e.message; err.hidden = false; go.disabled = false; } } }, title);
    const m = modal({ title, subtitle: `${item.customerName} · بلاغ #${orderNo(item)}`, body: h("div", { class: "form-grid" }, err, field("التعليق", txt, { wide: true })), footer: [h("button", { class: "btn ghost", type: "button", onClick: () => m.close() }, "رجوع"), go] });
    txt.focus(); txt.addEventListener("keydown", e => { if (e.ctrlKey && e.key === "Enter") go.click(); });
  }
  function drawDetail() {
    const i = items.find(x => x.visitId === cur); S.list.querySelectorAll(".rv-item").forEach(el => el.classList.toggle("on", Number(el.dataset.id) === cur));
    if (!i) return detail.replaceChildren(empty("اختر زيارة من القائمة", "حرّك بالأسهم ↑ ↓"));
    const pend = i.visitStatus === "pending_followup";
    detail.replaceChildren(h("div", { class: "rv-doc" },
      h("header", { class: "rv-head" }, h("div", null, h("small", null, `بلاغ #${orderNo(i)}${i.globalVisitNumber ? ` · الشركة الأم ${i.globalVisitNumber}` : ""}`), h("h3", null, i.customerName), h("span", { class: "num dim" }, i.phone1 || "")), h("div", { class: "rv-badges" }, statusBadge(i.visitStatus, i.statusLabel), i.isRepeat && pill("زيارة مكررة", "red"))),
      h("div", { class: "dk-kvs" }, kv("الفني", i.technicianName), kv("وقت الإغلاق", fmtDateTime(i.submittedAt)), kv("الجهاز", [i.productType, i.brand, i.model].filter(Boolean).join(" · ")), kv("السيريال", i.serialNumber), kv("رقم الزيارة في الشركة الأم", i.globalVisitNumber)),
      deviceDatesLine(i, user, load),
      h("div", { class: "rv-report" }, h("small", null, "تقرير الفني"), h("p", null, i.report || i.postponeReason || "بدون تقرير")),
      i.files?.length > 0 && h("div", { class: "rv-files" }, h("small", null, `المرفقات (${i.files.length})`), fileGrid(i.files)),
      hasPerm(user, "complaint_create") && h("button", { type: "button", class: "dk-link", onClick: () => openComplaintForm(i.orderId, () => window.dispatchEvent(new Event("golden:badges")), i.orderNumber, i.visitId) }, "تسجيل شكوى على هذه الزيارة"),
      pend && h("footer", { class: "rv-actions" }, h("button", { type: "button", class: "dk-btn gold", onClick: () => decide(i, "approve") }, icon("check", 15), "اعتماد", h("kbd", null, "A")), h("button", { type: "button", class: "dk-btn", onClick: () => decide(i, "return") }, "إعادة للفني", h("kbd", null, "R")), h("button", { type: "button", class: "dk-btn danger", onClick: () => decide(i, "cancel") }, "إلغاء", h("kbd", null, "X")))));
  }
  async function load() {
    const my = ++seq; list.replaceChildren(skeleton(7));
    try {
      items = await api("GET", `/api/followup?status=${status}`); if (my !== seq) return;
      if (!items.length) { list.replaceChildren(empty("لا توجد زيارات هنا", status === "pending_followup" ? "كل الزيارات تم اعتمادها. أحسنت!" : "")); cur = null; return drawDetail(); }
      if (!items.some(x => x.visitId === cur)) cur = items[0].visitId;
      list.replaceChildren(items.map(i => h("button", { type: "button", class: "rv-item", "data-id": i.visitId, onClick: () => { cur = i.visitId; drawDetail(); } }, h("div", { class: "rv-it-top" }, h("b", null, i.customerName), h("small", { class: "num" }, fmtDateTime(i.submittedAt))), h("div", { class: "rv-it-sub" }, h("span", null, i.technicianName), h("span", { class: "num dim" }, `#${orderNo(i)}${i.globalVisitNumber ? ` · ${i.globalVisitNumber}` : ""}`), i.isRepeat && pill("مكررة", "red")), h("p", null, (i.report || i.postponeReason || "بدون تقرير").slice(0, 90)))));
      drawDetail();
    } catch (e) { list.replaceChildren(h("div", { class: "form-error" }, e.message)); }
  }
  pageKeys(root, e => {
    if (e.target.matches("input,textarea,select") || document.querySelector(".overlay")) return; const k = kk(e), i = items.findIndex(x => x.visitId === cur), it = items[i];
    if (e.key === "ArrowDown" || k === "j") { e.preventDefault(); if (items[i + 1]) { cur = items[i + 1].visitId; drawDetail(); S.list.querySelector(".rv-item.on")?.scrollIntoView({ block: "nearest" }); } }
    else if (e.key === "ArrowUp" || k === "k") { e.preventDefault(); if (items[i - 1]) { cur = items[i - 1].visitId; drawDetail(); S.list.querySelector(".rv-item.on")?.scrollIntoView({ block: "nearest" }); } }
    else if (it?.visitStatus === "pending_followup" && !e.ctrlKey) { if (k === "a") decide(it, "approve"); else if (k === "r") decide(it, "return"); else if (k === "x") decide(it, "cancel"); }
  });
  root.replaceChildren(h("div", { class: "dk-page full", tabindex: 0 }, pageHead("مراجعة الجودة", "المتابعة والاعتماد", "راجع تقرير الفني وصور الزيارة قبل الاعتماد النهائي — A اعتماد · R إعادة · X إلغاء"), S.el));
  await load();
}
