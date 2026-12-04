/* الشكاوى — صندوق وارد (قائمة) + محادثة/معالجة الشكوى في اللوحة الجانبية */
import { h, icon, api, toast, modal, field, fmtDateTime, fmtNum, empty, skeleton, confirmBox, hasPerm, split, seg, pill, kv, paneHead, pageHead } from "../dk.js";
import { orderNo } from "../orderno.js";
import { openOrder } from "./orders.js";
import { COMPLAINT_CATS, COMPLAINT_STATUS, PRIORITY } from "./extras.js";

const TONE = { open: "red", in_progress: "gold", resolved: "green", closed: "gray" }, PT = { critical: "red", high: "gold", normal: "gray" };
export async function complaints(root, user) {
  let status = "all", cur = null, seq = 0; const S = split({ paneW: 460 }), list = h("div", { class: "tk-list" });
  S.list.append(h("div", { class: "rv-tabs" }, seg([["all", "الكل"], ...Object.entries(COMPLAINT_STATUS)], status, v => { status = v; load(); })), list);
  async function load() {
    const my = ++seq; list.replaceChildren(skeleton(6));
    const items = await api("GET", `/api/complaints?status=${status}`); if (my !== seq) return;
    if (!items.length) return list.replaceChildren(empty("لا توجد شكاوى", "تظهر هنا الشكاوى المسجلة وتقييمات العملاء المنخفضة"));
    list.replaceChildren(items.map(c => h("button", { type: "button", class: `tk ${c.id === cur ? "on" : ""}`, "data-id": c.id, onClick: () => open(c) }, h("span", { class: `tk-bar ${PT[c.priority]}` }), h("div", { class: "tk-main" }, h("div", { class: "tk-top" }, h("b", null, c.customerName), h("small", { class: "num" }, fmtDateTime(c.createdAt))), h("div", { class: "tk-sub" }, h("span", null, COMPLAINT_CATS[c.category] || c.category), h("span", { class: "dim num" }, `#${c.id} · بلاغ #${orderNo(c)}`), c.technicianName && h("span", { class: "dim" }, c.technicianName)), h("div", { class: "tk-tags" }, pill(PRIORITY[c.priority], PT[c.priority]), pill(COMPLAINT_STATUS[c.status], TONE[c.status]), c.needsNewVisit && pill("تحتاج زيارة", "red"))))));
  }
  async function open(c) {
    cur = c.id; list.querySelectorAll(".tk").forEach(el => el.classList.toggle("on", Number(el.dataset.id) === c.id));
    const body = h("div", { class: "dk-pane-body" }, skeleton(6)); S.openPane(h("div", { class: "dk-pane-in" }, paneHead(c.customerName, `شكوى #${c.id} · بلاغ #${orderNo(c)}`, () => { cur = null; S.closePane(); list.querySelectorAll(".tk.on").forEach(e => e.classList.remove("on")); }), body));
    const comments = await api("GET", `/api/complaints/${c.id}/comments`);
    const st = h("select", null, Object.entries(COMPLAINT_STATUS).map(([v, l]) => h("option", { value: v, selected: v === c.status }, l))), res = h("textarea", { rows: 3, placeholder: "نتيجة المعالجة (مطلوبة عند الحل أو الإغلاق)" }); res.value = c.resolution || "";
    const cm = h("input", { placeholder: "اكتب تعليقًا واضغط Enter…" });
    const send = async () => { if (!cm.value.trim()) return; try { await api("POST", `/api/complaints/${c.id}/comments`, { body: cm.value }); open(c); } catch (x) { toast(x.message, "err"); } };
    cm.addEventListener("keydown", e => e.key === "Enter" && send());
    const reopen = async () => {
      const techs = await api("GET", "/api/accounts");
      const sel = h("select", null, h("option", { value: "" }, "اختر فنيًا…"), techs.filter(a => a.role === "technician" && !a.disabled).map(a => h("option", { value: a.id, selected: Number(a.id) === Number(c.technicianId) }, a.displayName)));
      const reason = h("textarea", { placeholder: "سبب إعادة الزيارة وتعليمات الفني" }), date = h("input", { type: "date" }), err = h("div", { class: "form-error", hidden: true }); let dlg;
      const go = h("button", { class: "dk-btn gold", type: "button", onClick: async e => { if (!sel.value || reason.value.trim().length < 4) { err.textContent = "اختر فنيًا واكتب سببًا واضحًا"; err.hidden = false; return; } const b = e.currentTarget; b.disabled = true; try { await api("POST", `/api/visits/${c.visitId}/reopen`, { technicianId: Number(sel.value), reason: reason.value, scheduledFor: date.value || undefined }); toast("أعيد فتح الزيارة وأُسندت للفني"); dlg.close(); S.closePane(); load(); window.dispatchEvent(new Event("golden:badges")); } catch (x) { err.textContent = x.message; err.hidden = false; b.disabled = false; } } }, "إعادة فتح وإسناد");
      dlg = modal({ title: "إعادة فتح الزيارة", subtitle: `الزيارة GLD-${String(c.visitId).padStart(6, "0")} · بلاغ #${orderNo(c)}`, body: h("div", { class: "form-grid" }, err, field("الفني", sel), field("الموعد الجديد (اختياري)", date), field("سبب إعادة الفتح", reason, { wide: true })), footer: [h("button", { class: "btn ghost", type: "button", onClick: () => dlg.close() }, "إلغاء"), go] });
    };
    body.replaceChildren(
      h("div", { class: "dk-kvs" }, kv("النوع", COMPLAINT_CATS[c.category]), kv("الأولوية", PRIORITY[c.priority]), kv("الوصف", c.description, true)),
      h("div", { class: "dk-chips" }, h("button", { type: "button", class: "dk-chipbtn", onClick: () => openOrder(c.orderId, user, load) }, icon("orders", 14), "فتح البلاغ"), c.visitId && hasPerm(user, "followup") && h("button", { type: "button", class: "dk-chipbtn gold", onClick: reopen }, "إعادة فتح الزيارة"),
        user.role === "admin" && h("button", { type: "button", class: "dk-chipbtn danger", onClick: async () => { if (!await confirmBox(`حذف الشكوى #${c.id} نهائيًا؟ سيبقى إجراء الحذف مسجلًا في سجل التدقيق.`, { okText: "حذف الشكوى", danger: true })) return; try { await api("DELETE", `/api/complaints/${c.id}`); toast("تم حذف الشكوى"); S.closePane(); load(); window.dispatchEvent(new Event("golden:badges")); } catch (x) { toast(x.message, "err"); } } }, icon("trash", 14), "حذف")),
      h("section", { class: "dk-sect" }, h("h4", null, "المعالجة"), h("div", { class: "dk-stack" }, st, res, h("div", null, h("button", { type: "button", class: "dk-btn gold", onClick: async () => { try { await api("PATCH", `/api/complaints/${c.id}`, { status: st.value, resolution: res.value || undefined }); toast("تم الحفظ"); S.closePane(); load(); } catch (x) { toast(x.message, "err"); } } }, "حفظ")))),
      h("section", { class: "dk-sect" }, h("h4", null, `المحادثة (${fmtNum(comments.length)})`), h("div", { class: "tk-thread" }, comments.length ? comments.map(x => h("div", { class: "tk-msg" }, h("b", null, x.author), h("p", null, x.body), h("small", null, fmtDateTime(x.created_at)))) : h("p", { class: "dim" }, "لا تعليقات بعد.")), h("div", { class: "tk-compose" }, cm, h("button", { type: "button", class: "dk-btn", onClick: send }, icon("send", 14), "إرسال"))));
  }
  root.replaceChildren(h("div", { class: "dk-page full" }, pageHead("جودة الخدمة", "الشكاوى", "سجّل الشكوى، حدد أولويتها، وتابع حتى الإغلاق بنتيجة واضحة."), S.el));
  await load();
}
