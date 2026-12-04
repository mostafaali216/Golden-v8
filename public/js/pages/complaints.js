import { h, api, toast, modal, field, fmtDateTime, fmtNum, empty, dataTable, pageHead, confirmBox, hasPerm } from "../ui.js";
import { orderNo } from "../orderno.js";
import { openOrder } from "./orders.js";
import { COMPLAINT_CATS, COMPLAINT_STATUS, PRIORITY } from "./extras.js";

const TONE = { open: "red", in_progress: "gold", resolved: "green", closed: "gray" }, PT = { critical: "red", high: "gold", normal: "gray" };
export async function complaints(root, user) {
  let status = "all"; const box = h("div");
  const chips = h("div", { class: "chips" }, [["all", "الكل"], ...Object.entries(COMPLAINT_STATUS)].map(([v, l]) => h("button", { class: `chip ${v === status ? "on" : ""}`, onClick: e => { status = v; chips.querySelectorAll(".chip").forEach(c => c.classList.toggle("on", c === e.currentTarget)); load(); } }, l)));
  async function load() {
    const list = await api("GET", `/api/complaints?status=${status}`);
    box.replaceChildren(list.length ? dataTable(["#", "العميل", "النوع", "الأولوية", "الحالة", "الفني", "التاريخ"], list.map(c => h("tr", { tabindex: 0, onClick: () => open(c), onKeydown: e => e.key === "Enter" && open(c) }, h("td", { class: "num" }, c.id), h("td", null, h("b", null, c.customerName), h("small", { class: "num" }, `بلاغ #${orderNo(c)}`)), h("td", null, COMPLAINT_CATS[c.category] || c.category), h("td", null, h("span", { class: `badge ${PT[c.priority]}` }, PRIORITY[c.priority])), h("td", null, h("span", { class: `badge ${TONE[c.status]}` }, COMPLAINT_STATUS[c.status])), h("td", null, c.technicianName || "—"), h("td", null, fmtDateTime(c.createdAt))))) : empty("لا توجد شكاوى", "تظهر هنا الشكاوى المسجلة وتقييمات العملاء المنخفضة"));
  }
  async function open(c) {
    const m = modal({ title: `شكوى #${c.id}`, subtitle: `${c.customerName} · بلاغ #${orderNo(c)}`, side: true, body: h("div", { class: "boot" }, h("span", { class: "spinner" })) });
    const comments = await api("GET", `/api/complaints/${c.id}/comments`);
    const st = h("select", null, Object.entries(COMPLAINT_STATUS).map(([v, l]) => h("option", { value: v, selected: v === c.status }, l))), res = h("textarea", { placeholder: "نتيجة المعالجة (مطلوبة عند الحل أو الإغلاق)" }, c.resolution || ""), cm = h("input", { placeholder: "أضف تعليقًا" });
    res.value = c.resolution || "";
    const reopen = async () => {
      const techs = await api("GET", "/api/accounts");
      const sel = h("select", null, h("option", { value: "" }, "اختر فنيًا…"), techs.filter(a => a.role === "technician" && !a.disabled).map(a => h("option", { value: a.id, selected: Number(a.id) === Number(c.technicianId) }, a.displayName)));
      const reason = h("textarea", { placeholder: "سبب إعادة الزيارة وتعليمات الفني" }), date = h("input", { type: "date" }), err = h("div", { class: "form-error", hidden: true });
      let dlg;
      const go = h("button", { class: "btn gold", onClick: async e => { if (!sel.value || reason.value.trim().length < 4) { err.textContent = "اختر فنيًا واكتب سببًا واضحًا"; err.hidden = false; return; } e.currentTarget.disabled = true; try { await api("POST", `/api/visits/${c.visitId}/reopen`, { technicianId: Number(sel.value), reason: reason.value, scheduledFor: date.value || undefined }); toast("أعيد فتح الزيارة وأُسندت للفني"); dlg.close(); m.close(); load(); window.dispatchEvent(new Event("golden:badges")); } catch (x) { err.textContent = x.message; err.hidden = false; e.currentTarget.disabled = false; } } }, "إعادة فتح وإسناد");
      dlg = modal({ title: "إعادة فتح الزيارة", subtitle: `الزيارة GLD-${String(c.visitId).padStart(6, "0")} · بلاغ #${orderNo(c)}`, body: h("div", { class: "form-grid" }, err, field("الفني", sel), field("الموعد الجديد (اختياري)", date), field("سبب إعادة الفتح", reason, { wide: true })), footer: [h("button", { class: "btn ghost", onClick: () => dlg.close() }, "إلغاء"), go] });
    };
    m.body.replaceChildren(h("div", { class: "kv" }, h("div", null, h("small", null, "النوع"), h("b", null, COMPLAINT_CATS[c.category])), h("div", null, h("small", null, "الأولوية"), h("b", null, PRIORITY[c.priority])), h("div", { class: "wide" }, h("small", null, "الوصف"), h("b", null, c.description || "—")), c.needsNewVisit && h("div", { class: "wide" }, h("span", { class: "badge red" }, "تحتاج زيارة جديدة"))),
      h("div", { class: "contact" }, h("button", { class: "btn sm", onClick: () => openOrder(c.orderId, user, load) }, "فتح البلاغ"), c.visitId && hasPerm(user, "followup") && h("button", { class: "btn sm gold", onClick: reopen }, "إعادة فتح الزيارة"), user.role === "admin" && h("button", { class: "btn sm danger", onClick: async () => { if (!await confirmBox(`حذف الشكوى #${c.id} نهائيًا؟ سيبقى إجراء الحذف مسجلًا في سجل التدقيق.`, { okText: "حذف الشكوى", danger: true })) return; try { await api("DELETE", `/api/complaints/${c.id}`); toast("تم حذف الشكوى"); m.close(); load(); window.dispatchEvent(new Event("golden:badges")); } catch (x) { toast(x.message, "err"); } } }, "حذف الشكوى")),
      h("div", { class: "sect" }, h("h3", null, "المعالجة"), h("div", { class: "form-grid" }, field("الحالة", st), field("النتيجة", res, { wide: true })), h("div", { class: "actions", style: "margin-top:10px" }, h("button", { class: "btn gold", onClick: async () => { try { await api("PATCH", `/api/complaints/${c.id}`, { status: st.value, resolution: res.value || undefined }); toast("تم الحفظ"); m.close(); load(); } catch (x) { toast(x.message, "err"); } } }, "حفظ"))),
      h("div", { class: "sect" }, h("h3", null, "التعليقات"), comments.map(x => h("div", { class: "comment" }, x.body, h("small", null, `${x.author} · ${fmtDateTime(x.created_at)}`))), h("div", { class: "actions" }, cm, h("button", { class: "btn", onClick: async () => { if (!cm.value.trim()) return; try { await api("POST", `/api/complaints/${c.id}/comments`, { body: cm.value }); m.close(); open(c); } catch (x) { toast(x.message, "err"); } } }, "إضافة"))));
  }
  root.replaceChildren(h("div", { class: "page" }, pageHead("جودة الخدمة", "الشكاوى", "سجّل الشكوى، حدد أولويتها، وتابع حتى الإغلاق بنتيجة واضحة."), h("section", { class: "card" }, h("div", { class: "toolbar" }, chips), box)));
  await load();
}
