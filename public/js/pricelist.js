import { h, api, toast, empty, fmtMoney } from "./ui.js";

/** قائمة الأسعار: أجرة كل عطل + سعر كل قطعة غيار. canWrite = صلاحية التعديل */
export async function priceListTab(box, canWrite) {
  const d = await api("GET", "/api/price-list"); let q = "";
  const search = h("input", { type: "search", placeholder: "بحث بالعطل أو القطعة أو الكود" }), out = h("div");
  const cell = (val, save) => { if (!canWrite) return h("span", { class: "num" }, val == null ? "—" : fmtMoney(val)); const i = h("input", { type: "number", min: 0, step: "0.01", value: val ?? "", inputmode: "decimal", class: "price-in", placeholder: "—" }); i.addEventListener("change", async () => { try { await save(i.value); toast("تم حفظ السعر"); } catch (e) { toast(e.message, "err"); } }); return i; };
  const draw = () => {
    const t = q.toLowerCase(), has = (...a) => !t || a.some(x => String(x || "").toLowerCase().includes(t));
    const faults = d.faults.filter(f => has(f.name, f.deviceKey)), parts = d.parts.filter(p => has(p.name, p.code, p.brand, p.deviceType));
    const tbl = (heads, rows) => h("div", { class: "table-wrap" }, h("table", { class: "tbl" }, h("thead", null, h("tr", null, heads.map(x => h("th", null, x)))), h("tbody", null, rows)));
    out.replaceChildren(
      h("h3", { class: "pl-h" }, "أسعار الأعطال (أجرة الإصلاح)"), faults.length ? tbl(["الجهاز", "العطل", "السعر"], faults.map(f => h("tr", null, h("td", null, f.deviceKey), h("td", null, f.name), h("td", null, cell(f.price, v => api("PUT", `/api/price-list/fault/${f.id}`, { price: v === "" ? null : Number(v) }).then(() => { f.price = v === "" ? null : Number(v); })))))) : empty("لا توجد أعطال", "أضف الأعطال من مكتبة الأعطال"),
      h("h3", { class: "pl-h" }, "أسعار قطع الغيار"), parts.length ? tbl(["القطعة", "الكود", "الماركة", "الجهاز", "السعر"], parts.map(p => h("tr", null, h("td", null, p.name), h("td", { dir: "ltr" }, p.code || "—"), h("td", null, p.brand || "—"), h("td", null, p.deviceType || "—"), h("td", null, cell(p.price, v => api("PUT", `/api/price-list/part/${p.id}`, { price: Number(v) }).then(() => { p.price = Number(v); })))))) : empty("لا توجد قطع", "أضف القطع من المخزن"));
  };
  search.addEventListener("input", () => { q = search.value.trim(); draw(); }); draw();
  box.replaceChildren(h("p", { class: "muted" }, "أجرة العطل وأسعار القطع في مكان واحد. تعديل السعر يُحفظ فورًا ويظهر للفنيين كمرجع."), h("div", { class: "toolbar" }, h("div", { class: "search" }, search)), out);
}
