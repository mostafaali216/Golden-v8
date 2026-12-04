/* واجهة الفني الميدانية: العهدة، السلف، الإشعارات، أدلة السيريال */
import { fmtDateTime } from "../ui.js";
import { orderNo } from "../orderno.js";
import { partInput, returnsSection } from "../partpick.js";
import { h, gi, api, toast, openSheet, formSheet, btn, pill, field, numIn, empty, skel, row, group, stagger, fab, kv, mfmt, shortTime } from "../gk.js";

const REQ = { requested: ["بانتظار المخزن", "gold"], partially_issued: ["صُرف جزئيًا", "blue"], issued: ["تم الصرف", "green"], rejected: ["مرفوض", "red"] };
const ADV = { pending: ["قيد المراجعة", "gold"], approved: ["معتمدة", "green"], rejected: ["مرفوضة", "red"] };

export async function custodyView(box) {
  box.replaceChildren(skel(3, true));
  const d = await api("GET", "/api/me/custody");
  function request() {
    const rows = [{ itemName: "", qty: 1 }], list = h("div", { class: "gk-lines-edit" });
    const draw = () => list.replaceChildren(...rows.map((r, i) => { const np = partInput(r.itemName, "ابحث باسم القطعة أو الكود"), n = np.input, q = h("input", { type: "number", min: 1, value: r.qty, inputmode: "numeric" }); n.oninput = () => r.itemName = n.value; q.oninput = () => r.qty = Number(q.value); return h("div", { class: "gk-inline" }, np, q, h("button", { class: "gk-icon sm", type: "button", "aria-label": "حذف", onClick: () => { rows.splice(i, 1); draw(); } }, gi("x", 16))); }), btn("صنف آخر", "ghost sm", () => { rows.push({ itemName: "", qty: 1 }); draw(); }, "plus"));
    draw(); formSheet({ title: "طلب عهدة", okText: "إرسال الطلب", fields: list, submit: () => api("POST", "/api/me/custody-request", { lines: rows.filter(r => r.itemName.trim()).map(r => ({ itemName: r.itemName, qty: r.qty })) }), done: () => { toast("تم إرسال الطلب لأمين المخزن"); custodyView(box); } });
  }
  box.replaceChildren(h("div", { class: "gk-stack" },
    group("عهدتي الحالية", ...(d.custody.length ? d.custody.map(c => row({ title: c.itemName, lead: gi("box", 22), trail: pill(`${c.quantity} ${c.unit || ""}`, "gold") })) : [empty("لا توجد عهدة معك", "اطلب عهدة من الزر +", "box")])),
    d.waste.length > 0 && group("تالف يجب تسليمه للمخزن", ...d.waste.map(w => row({ title: w.itemName, trail: pill(`${w.quantity - w.returnedQty} متبقٍ`, "red") }))),
    d.requests.length > 0 && group("طلباتي", ...d.requests.map(r => row({ title: r.kind === "custody" ? "طلب عهدة" : `قطع غيار لبلاغ #${orderNo(r)}`, sub: r.lines.map(l => `${l.itemName} ${l.issuedQty}/${l.requestedQty}`).join("، "), trail: pill(...(REQ[r.status] || [r.status, "gray"])) }))),
    fab("طلب عهدة", "plus", request))); stagger(box);
  box.append(await returnsSection(d.custody, d.waste, () => custodyView(box)));
}

export async function advancesView(box) {
  box.replaceChildren(skel(3, true));
  const list = await api("GET", "/api/me/advances");
  const ask = () => { const a = h("input", { type: "number", min: 1, inputmode: "decimal" }), p = h("input", { placeholder: "سبب الطلب" }); formSheet({ title: "طلب سلفة", okText: "إرسال", fields: [field("المبلغ", a), field("السبب", p)], submit: () => api("POST", "/api/me/advances", { amount: a.value, purpose: p.value }), done: () => { toast("تم إرسال الطلب للمحاسب"); advancesView(box); } }); };
  const total = list.filter(a => a.status === "approved").reduce((s, a) => s + Number(a.amount), 0);
  box.replaceChildren(h("div", { class: "gk-stack" },
    h("div", { class: "gk-wallet" }, h("small", null, "إجمالي السلف المعتمدة"), h("div", { class: "gk-wallet-n" }, h("strong", null, mfmt(total)), h("span", null, "جنيه"))),
    list.length ? group("طلباتي", ...list.map(a => row({ title: `${mfmt(a.amount)} جنيه`, sub: `${a.purpose || ""} · ${shortTime(a.created_at)}`, trail: pill(...(ADV[a.status] || [a.status, "gray"])) }))) : empty("لا توجد طلبات سلف", "اطلب سلفة وسيراجعها المحاسب", "finance"),
    fab("طلب سلفة", "plus", ask))); stagger(box);
}

export async function notificationsView(box, onRead) {
  box.replaceChildren(skel(3));
  const list = await api("GET", "/api/me/notifications");
  box.replaceChildren(list.length ? group("الإشعارات", ...list.map(n => row({ title: n.title, sub: `${n.message} · ${shortTime(n.created_at)}`, lead: gi("bell", 22), trail: !n.read_at && pill("جديد", "gold"), tone: n.read_at ? "" : "unread" }))) : empty("لا توجد إشعارات", "", "bell")); stagger(box);
  if (list.some(n => !n.read_at)) { await api("POST", "/api/me/notifications/read").catch(() => {}); onRead?.(); }
}

export async function serialGuides(brandId) {
  const s = openSheet({ title: "كيف أجد السيريال؟", body: skel(2, true) });
  try { const g = await api("GET", `/api/serial-guides?brandId=${brandId}`); s.body.replaceChildren(...(g.length ? g.map(x => h("div", { class: "gk-guide" }, h("b", null, x.title), x.note && h("p", null, x.note), x.imageUrl && h("img", { src: x.imageUrl, alt: x.title }))) : [empty("لا يوجد دليل لهذه الماركة بعد", "", "image")])); }
  catch (e) { s.body.replaceChildren(h("div", { class: "gk-err" }, e.message)); }
}
