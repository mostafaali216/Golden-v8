import { h, icon, api, toast, modal, field, empty } from "./ui.js";

/** اختيار القطع للفني: قائمة قابلة للبحث تعرض الكود والمتاح بالمخزن ورصيد عهدته */
let cache = null, at = 0, n = 0;
export async function loadParts(force = false) {
  if (!force && cache && Date.now() - at < 60000) return cache;
  try { cache = await api("GET", "/api/me/parts"); at = Date.now(); } catch { cache ||= []; }
  return cache;
}
export function partInput(value, placeholder = "ابحث باسم القطعة أو الكود", onPick) {
  const id = `pp-${++n}`, dl = h("datalist", { id }), inp = h("input", { value: value || "", placeholder, list: id, autocomplete: "off" });
  loadParts().then(l => dl.replaceChildren(...l.map(p => h("option", { value: p.name, label: `${p.code ? p.code + " · " : ""}${p.brand ? p.brand + " · " : ""}متوفر ${p.stock}${p.mine ? ` · عهدتي ${p.mine}` : ""}` }))));
  inp.addEventListener("change", () => { const p = (cache || []).find(x => x.name === inp.value); if (p) onPick?.(p); });
  const box = h("span", { class: "part-pick" }, inp, dl); box.input = inp; return box;
}

const ST = { pending: ["بانتظار المخزن", "gold"], received: ["تم الاستلام", "green"], rejected: ["مرفوض", "red"] };
/** عهدتي/تالفي: أزرار تسليم وإرجاع للمخزن + حالة طلباتي */
export async function returnsSection(custody, waste, refresh) {
  const mine = await api("GET", "/api/me/returns").catch(() => []);
  const ask = (kind, itemName, max) => {
    const q = h("input", { type: "number", min: 1, max, value: max, inputmode: "numeric" }), note = h("input", { placeholder: "ملاحظة (اختياري)" }), err = h("div", { class: "form-error", hidden: true });
    const m = modal({ title: kind === "custody" ? `إرجاع للمخزن: ${itemName}` : `تسليم تالف: ${itemName}`, subtitle: "يُخصم من رصيدك بعد أن يستلمه أمين المخزن", body: h("div", null, err, h("div", { class: "form-grid" }, field("الكمية", q), field("ملاحظة", note))),
      footer: [h("button", { class: "btn ghost", type: "button", onClick: () => m.close() }, "إلغاء"), h("button", { class: "btn gold", type: "button", onClick: async e => { const b = e.currentTarget; b.disabled = true; try { await api("POST", "/api/me/returns", { kind, itemName, qty: Number(q.value), note: note.value }); toast("أُرسل الطلب لأمين المخزن"); m.close(); refresh?.(); } catch (x) { err.textContent = x.message; err.hidden = false; b.disabled = false; } } }, "إرسال")] });
  };
  const row = (name, left, kind) => h("div", { class: "toggle-row" }, h("b", null, name), h("span", { class: `badge ${kind === "custody" ? "gold" : "red"} num` }, `${left}`), h("button", { class: "btn sm", type: "button", onClick: () => ask(kind, name, left) }, kind === "custody" ? "إرجاع للمخزن" : "تسليم للمخزن"));
  const wasteBy = {}; for (const w of waste) wasteBy[w.itemName] = (wasteBy[w.itemName] || 0) + (w.quantity - w.returnedQty);
  const wl = Object.entries(wasteBy).filter(([, v]) => v > 0);
  return h("div", { class: "ret-sec" },
    custody.length > 0 && h("section", { class: "card", style: "margin-top:14px" }, h("div", { class: "card-head" }, h("h3", null, "إرجاع عهدة للمخزن")), h("div", { class: "card-body" }, custody.map(c => row(c.itemName, c.quantity, "custody")))),
    wl.length > 0 && h("section", { class: "card", style: "margin-top:14px" }, h("div", { class: "card-head" }, h("h3", null, "تسليم التوالف للمخزن")), h("div", { class: "card-body" }, wl.map(([k, v]) => row(k, v, "defective")))),
    mine.length > 0 && h("section", { class: "card", style: "margin-top:14px" }, h("div", { class: "card-head" }, h("h3", null, "طلبات التسليم والإرجاع")), h("div", { class: "card-body" }, mine.slice(0, 12).map(r => h("div", { class: "toggle-row" }, h("b", null, `${r.kind === "custody" ? "إرجاع" : "تالف"}: ${r.itemName} × ${r.quantity}`), h("span", { class: `badge ${ST[r.status][1]}` }, ST[r.status][0]))))));
}
