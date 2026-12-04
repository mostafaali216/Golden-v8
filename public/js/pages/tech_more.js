import { partInput, returnsSection } from "../partpick.js";
import { orderNo } from "../orderno.js";
import { h, icon, api, toast, modal, field, fmtDateTime, fmtMoney, empty, skeleton } from "../ui.js";

const REQ = { requested: ["بانتظار المخزن", "gold"], partially_issued: ["صُرف جزئيًا", "blue"], issued: ["تم الصرف", "green"], rejected: ["مرفوض", "red"] };
const ADV = { pending: ["قيد المراجعة", "gold"], approved: ["معتمدة", "green"], rejected: ["مرفوضة", "red"] };

/** عهدتي: الرصيد + طلب عهدة + التالف المطلوب تسليمه */
export async function custodyView(box) {
  box.replaceChildren(skeleton());
  const d = await api("GET", "/api/me/custody");
  function request() {
    const rows = [{ itemName: "", qty: 1 }], list = h("div"), err = h("div", { class: "form-error", hidden: true });
    const draw = () => list.replaceChildren(...rows.map((r, i) => { const np = partInput(r.itemName, "ابحث باسم القطعة أو الكود"), n = np.input, q = h("input", { type: "number", min: 1, value: r.qty }); n.oninput = () => r.itemName = n.value; q.oninput = () => r.qty = Number(q.value); return h("div", { class: "part-row" }, np, q, h("button", { class: "icon-btn", type: "button", "aria-label": "حذف", onClick: () => { rows.splice(i, 1); draw(); } }, icon("x"))); }), h("button", { class: "btn sm", type: "button", onClick: () => { rows.push({ itemName: "", qty: 1 }); draw(); } }, icon("plus", 15), "صنف آخر"));
    draw();
    const m = modal({ title: "طلب عهدة", body: h("div", null, err, list), footer: [h("button", { class: "btn ghost", onClick: () => m.close() }, "إلغاء"), h("button", { class: "btn gold", onClick: async () => { try { await api("POST", "/api/me/custody-request", { lines: rows.filter(r => r.itemName.trim()).map(r => ({ itemName: r.itemName, qty: r.qty })) }); toast("تم إرسال الطلب لأمين المخزن"); m.close(); custodyView(box); } catch (x) { err.textContent = x.message; err.hidden = false; } } }, "إرسال الطلب")] });
  }
  box.replaceChildren(h("div", { class: "actions", style: "margin-bottom:12px" }, h("button", { class: "btn gold", onClick: request }, icon("plus", 16), "طلب عهدة")),
    h("section", { class: "card" }, h("div", { class: "card-head" }, h("h3", null, "عهدتي الحالية")), h("div", { class: "card-body" }, d.custody.length ? d.custody.map(c => h("div", { class: "toggle-row" }, h("b", null, c.itemName), h("span", { class: "badge gold num" }, `${c.quantity} ${c.unit || ""}`))) : empty("لا توجد عهدة معك"))),
    d.waste.length > 0 && h("section", { class: "card", style: "margin-top:14px" }, h("div", { class: "card-head" }, h("h3", null, "تالف يجب تسليمه للمخزن")), h("div", { class: "card-body" }, d.waste.map(w => h("div", { class: "toggle-row" }, h("b", null, w.itemName), h("span", { class: "badge red num" }, `${w.quantity - w.returnedQty} متبقٍ`))))),
    d.requests.length > 0 && h("section", { class: "card", style: "margin-top:14px" }, h("div", { class: "card-head" }, h("h3", null, "طلباتي")), h("div", { class: "card-body" }, d.requests.map(r => h("div", { class: "toggle-row", style: "align-items:flex-start" }, h("div", null, h("b", null, r.kind === "custody" ? "طلب عهدة" : `قطع غيار لبلاغ #${orderNo(r)}`), h("small", { class: "muted", style: "display:block" }, r.lines.map(l => `${l.itemName} ${l.issuedQty}/${l.requestedQty}`).join("، "))), h("span", { class: `badge ${(REQ[r.status] || [0, "gray"])[1]}` }, (REQ[r.status] || [r.status])[0]))))));
  box.append(await returnsSection(d.custody, d.waste, () => custodyView(box)));
}

/** السلف */
export async function advancesView(box) {
  box.replaceChildren(skeleton());
  const list = await api("GET", "/api/me/advances");
  function ask() {
    const a = h("input", { type: "number", min: 1, inputmode: "decimal" }), p = h("input", { placeholder: "سبب الطلب" }), err = h("div", { class: "form-error", hidden: true });
    const m = modal({ title: "طلب سلفة", body: h("div", null, err, h("div", { class: "form-grid" }, field("المبلغ", a), field("السبب", p))), footer: [h("button", { class: "btn ghost", onClick: () => m.close() }, "إلغاء"), h("button", { class: "btn gold", onClick: async () => { try { await api("POST", "/api/me/advances", { amount: a.value, purpose: p.value }); toast("تم إرسال الطلب للمحاسب"); m.close(); advancesView(box); } catch (x) { err.textContent = x.message; err.hidden = false; } } }, "إرسال")] });
  }
  box.replaceChildren(h("div", { class: "actions", style: "margin-bottom:12px" }, h("button", { class: "btn gold", onClick: ask }, icon("plus", 16), "طلب سلفة")),
    list.length ? h("section", { class: "card" }, h("div", { class: "card-body" }, list.map(a => h("div", { class: "toggle-row" }, h("div", null, h("b", { class: "num" }, `${fmtMoney(a.amount)} جنيه`), h("small", { class: "muted", style: "display:block" }, `${a.purpose || ""} · ${fmtDateTime(a.created_at)}`)), h("span", { class: `badge ${(ADV[a.status] || [0, "gray"])[1]}` }, (ADV[a.status] || [a.status])[0]))))) : empty("لا توجد طلبات سلف", "اطلب سلفة وسيراجعها المحاسب"));
}

/** الإشعارات (الخصومات والسلف) */
export async function notificationsView(box, onRead) {
  box.replaceChildren(skeleton());
  const list = await api("GET", "/api/me/notifications");
  box.replaceChildren(list.length ? h("section", { class: "card" }, h("div", { class: "card-body" }, list.map(n => h("div", { class: "toggle-row", style: "align-items:flex-start" }, h("div", null, h("b", null, n.title), h("small", { class: "muted", style: "display:block" }, n.message), h("small", { class: "muted" }, fmtDateTime(n.created_at))), !n.read_at && h("span", { class: "badge gold" }, "جديد"))))) : empty("لا توجد إشعارات"));
  if (list.some(n => !n.read_at)) { await api("POST", "/api/me/notifications/read").catch(() => {}); onRead?.(); }
}

/** أدلة قراءة السيريال للماركة المختارة */
export async function serialGuides(brandId) {
  const m = modal({ title: "كيف أجد السيريال؟", body: skeleton() });
  try {
    const g = await api("GET", `/api/serial-guides?brandId=${brandId}`);
    m.body.replaceChildren(...(g.length ? g.map(x => h("div", { class: "sect" }, h("h3", null, x.title), x.note && h("p", null, x.note), x.imageUrl && h("img", { src: x.imageUrl, alt: x.title, style: "max-width:100%;border-radius:12px" }))) : [empty("لا يوجد دليل لهذه الماركة بعد")]));
  } catch (e) { m.body.replaceChildren(h("div", { class: "form-error" }, e.message)); }
}
