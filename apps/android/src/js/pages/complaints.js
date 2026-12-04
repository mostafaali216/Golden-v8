/* الشكاوى — تذاكر + محادثة داخل ورقة سفلية */
import { hasPerm } from "../ui.js";
import { orderNo } from "../orderno.js";
import { openOrder } from "./orders.js";
import { COMPLAINT_CATS, COMPLAINT_STATUS, PRIORITY } from "./extras.js";
import { h, gi, api, toast, openSheet, confirmSheet, btn, pill, field, errBox, showErr, empty, skel, chips, kv, stagger, shortTime, techs, page } from "../gk.js";

const TONE = { open: "red", in_progress: "gold", resolved: "green", closed: "gray" }, PT = { critical: "red", high: "gold", normal: "gray" };
export async function complaints(root, user) {
  let status = "all"; const box = h("div", { class: "gk-feed" });
  async function load() {
    box.replaceChildren(skel(4, true));
    const list = await api("GET", `/api/complaints?status=${status}`);
    box.replaceChildren(...(list.length ? list.map(c => h("button", { class: `gk-ticket ${c.status}`, type: "button", onClick: () => open(c) }, h("span", { class: "gk-ticket-id" }, `#${c.id}`), h("div", { class: "gk-ticket-main" }, h("div", { class: "gk-ticket-top" }, h("b", null, c.customerName), pill(COMPLAINT_STATUS[c.status], TONE[c.status])), h("small", null, `${COMPLAINT_CATS[c.category] || c.category} · بلاغ #${orderNo(c)}`), h("div", { class: "gk-ticket-foot" }, pill(PRIORITY[c.priority], PT[c.priority]), h("small", null, `${c.technicianName || "—"} · ${shortTime(c.createdAt)}`))))) : [empty("لا توجد شكاوى", "تظهر هنا الشكاوى المسجلة وتقييمات العملاء المنخفضة", "complaint")])); stagger(box);
  }
  async function open(c) {
    const s = openSheet({ title: `شكوى #${c.id}`, subtitle: `${c.customerName} · بلاغ #${orderNo(c)}`, tall: true, body: skel(3) });
    const comments = await api("GET", `/api/complaints/${c.id}/comments`);
    const st = h("select", null, Object.entries(COMPLAINT_STATUS).map(([v, l]) => h("option", { value: v, selected: v === c.status }, l))), res = h("textarea", { placeholder: "نتيجة المعالجة (مطلوبة عند الحل أو الإغلاق)" }), cm = h("input", { placeholder: "اكتب تعليقًا…" }); res.value = c.resolution || "";
    const reopen = async () => {
      const tl = await techs(), pickSel = h("select", null, h("option", { value: "" }, "اختر فنيًا…"), tl.map(a => h("option", { value: a.id, selected: Number(a.id) === Number(c.technicianId) }, a.displayName))), reason = h("textarea", { placeholder: "سبب إعادة الزيارة وتعليمات الفني" }), date = h("input", { type: "date" }), err = errBox();
      const go = btn("إعادة فتح وإسناد", "gold", async () => { if (!pickSel.value || reason.value.trim().length < 4) return showErr(err, "اختر فنيًا واكتب سببًا واضحًا"); go.disabled = true; try { await api("POST", `/api/visits/${c.visitId}/reopen`, { technicianId: Number(pickSel.value), reason: reason.value, scheduledFor: date.value || undefined }); toast("أعيد فتح الزيارة وأُسندت للفني"); d.close(); s.close(); load(); window.dispatchEvent(new Event("golden:badges")); } catch (x) { showErr(err, x.message); go.disabled = false; } }, "check");
      const d = openSheet({ title: "إعادة فتح الزيارة", subtitle: `GLD-${String(c.visitId).padStart(6, "0")}`, body: [err, field("الفني", pickSel), field("الموعد الجديد (اختياري)", date), field("سبب إعادة الفتح", reason)], footer: go });
    };
    const thread = h("div", { class: "gk-thread" }, h("div", { class: "gk-bub in" }, h("small", null, `${c.customerName} · ${COMPLAINT_CATS[c.category]}`), c.description || "—"), c.needsNewVisit && pill("تحتاج زيارة جديدة", "red"), comments.map(x => h("div", { class: "gk-bub out" }, x.body, h("small", null, `${x.author} · ${shortTime(x.created_at)}`))), c.resolution && h("div", { class: "gk-bub res" }, h("small", null, "النتيجة"), c.resolution));
    const send = h("button", { class: "gk-send", type: "button", "aria-label": "إرسال", onClick: async () => { if (!cm.value.trim()) return; try { await api("POST", `/api/complaints/${c.id}/comments`, { body: cm.value }); s.close(); open(c); } catch (x) { toast(x.message, "err"); } } }, gi("send", 20));
    s.body.replaceChildren(
      h("div", { class: "gk-acts" }, btn("فتح البلاغ", "sm", () => openOrder(c.orderId, user, load), "orders"), c.visitId && hasPerm(user, "followup") && btn("إعادة فتح الزيارة", "sm gold", reopen, "refresh"), user.role === "admin" && btn("حذف", "sm danger", async () => { if (!await confirmSheet(`حذف الشكوى #${c.id} نهائيًا؟ سيبقى الإجراء مسجلًا في سجل التدقيق.`, { okText: "حذف الشكوى", danger: true })) return; try { await api("DELETE", `/api/complaints/${c.id}`); toast("تم حذف الشكوى"); s.close(); load(); window.dispatchEvent(new Event("golden:badges")); } catch (x) { toast(x.message, "err"); } }, "trash")),
      thread, h("div", { class: "gk-composer" }, cm, send),
      h("div", { class: "gk-form" }, field("الحالة", st), field("النتيجة", res), btn("حفظ المعالجة", "gold", async () => { try { await api("PATCH", `/api/complaints/${c.id}`, { status: st.value, resolution: res.value || undefined }); toast("تم الحفظ"); s.close(); load(); } catch (x) { toast(x.message, "err"); } }, "check")));
  }
  root.replaceChildren(page(h("div", { class: "gk-sticky" }, chips([["all", "الكل"], ...Object.entries(COMPLAINT_STATUS)], status, v => { status = v; load(); })), box));
  await load();
}
