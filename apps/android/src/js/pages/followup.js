/* المتابعة والاعتماد — رزمة بطاقات كبيرة (تمرير جانبي بين الزيارات) + قرار بورقة سفلية */
import { hasPerm } from "../ui.js";
import { orderNo } from "../orderno.js";
import { openComplaintForm } from "./extras.js";
import { gkFiles, deviceDates, h, gi, api, toast, openSheet, btn, pill, field, errBox, showErr, empty, skel, chips, kv, stagger, shortTime, statusPill, buzz, page, fmtNum } from "../gk.js";

const TABS = [["pending_followup", "بانتظار الاعتماد"], ["completed", "معتمدة"], ["cancelled", "ملغاة"], ["postponed", "مؤجلة"], ["needs_parts", "قطع غيار"]];
export async function followup(root, user) {
  let status = "pending_followup", items = [], idx = 0;
  const stage = h("div", { class: "gk-deck" }), nav = h("div", { class: "gk-deck-nav" });

  function decide(item, kind) {
    const title = { approve: "اعتماد الزيارة", cancel: "إلغاء الزيارة", return: "إعادة للفني" }[kind];
    const txt = h("textarea", { placeholder: kind === "approve" ? "ملاحظتك على الزيارة (مطلوبة)" : "اكتب السبب بوضوح (مطلوب)" }), err = errBox();
    const go = btn(title, kind === "approve" ? "gold" : "danger", async () => { go.disabled = true; err.hidden = true; try { await api("POST", `/api/visits/${item.visitId}/${kind}`, { comment: txt.value }); toast("تم الحفظ"); s.close(); window.dispatchEvent(new Event("golden:badges")); load(); } catch (e) { showErr(err, e.message); go.disabled = false; } }, kind === "approve" ? "check" : "x");
    const s = openSheet({ title, subtitle: `${item.customerName} · بلاغ #${orderNo(item)}`, body: [err, field("التعليق", txt)], footer: go }); setTimeout(() => txt.focus(), 400);
  }
  function card(i) {
    const pend = i.visitStatus === "pending_followup";
    return h("article", { class: "gk-review" },
      h("header", null, h("div", null, h("h3", null, i.customerName), h("small", null, `بلاغ #${orderNo(i)}${i.globalVisitNumber ? " · الشركة الأم: " + i.globalVisitNumber : ""}${i.phone1 ? " · " + i.phone1 : ""}`)), h("div", { class: "gk-col-end" }, statusPill(i.visitStatus, i.statusLabel), i.isRepeat && pill("زيارة مكررة", "red"))),
      h("div", { class: "gk-kvs" }, kv("الفني", i.technicianName), kv("وقت الإغلاق", shortTime(i.submittedAt)), kv("الجهاز", [i.productType, i.brand, i.model].filter(Boolean).join(" · ")), kv("السيريال", i.serialNumber)),
      h("div", { class: "gk-quote" }, h("small", null, "تقرير الفني"), h("p", null, i.report || i.postponeReason || "بدون تقرير")),
      deviceDates(i, user, load),
      i.files.length > 0 && gkFiles(i.files, true),
      hasPerm(user, "complaint_create") && btn("تسجيل شكوى على هذه الزيارة", "ghost sm", () => openComplaintForm(i.orderId, () => window.dispatchEvent(new Event("golden:badges")), i.orderNumber, i.visitId), "complaint"),
      pend && h("div", { class: "gk-decide" }, btn("إلغاء", "danger", () => decide(i, "cancel"), "x"), btn("إعادة للفني", "", () => decide(i, "return"), "back"), btn("اعتماد", "gold", () => decide(i, "approve"), "check")));
  }
  function draw() {
    if (!items.length) { stage.replaceChildren(empty("لا توجد زيارات هنا", status === "pending_followup" ? "كل الزيارات تم اعتمادها. أحسنت!" : "", "followup")); nav.replaceChildren(); return; }
    idx = Math.max(0, Math.min(items.length - 1, idx));
    const c = card(items[idx]); c.classList.add("gk-flip"); stage.replaceChildren(c);
    nav.replaceChildren(h("button", { class: "gk-icon", type: "button", disabled: idx === 0, "aria-label": "السابق", onClick: () => { idx--; draw(); buzz(6); } }, gi("chev", 22)), h("span", null, `${fmtNum(idx + 1)} من ${fmtNum(items.length)}`), h("button", { class: "gk-icon flip", type: "button", disabled: idx === items.length - 1, "aria-label": "التالي", onClick: () => { idx++; draw(); buzz(6); } }, gi("back", 22)));
  }
  /* تمرير جانبي للتنقل بين البطاقات */
  let x0 = null; stage.addEventListener("touchstart", e => { x0 = e.touches[0].clientX; }, { passive: true });
  stage.addEventListener("touchend", e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 70) { idx += dx > 0 ? 1 : -1; draw(); buzz(8); } });
  async function load() { stage.replaceChildren(skel(1, true)); try { items = await api("GET", `/api/followup?status=${status}`); idx = 0; draw(); } catch (e) { stage.replaceChildren(h("div", { class: "gk-err" }, e.message)); } }
  root.replaceChildren(page(h("div", { class: "gk-sticky" }, chips(TABS, status, v => { status = v; load(); })), stage, nav));
  await load();
}
