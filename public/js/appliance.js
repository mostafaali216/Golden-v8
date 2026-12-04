import { h, api, modal, toast, field } from "./ui.js";
export const HOME = "أجهزة منزلية";
let cache = null;
export async function applianceTypes(force = false) { if (!cache || force) cache = (await api("GET", "/api/appliance-types")).items; return cache; }

/** قائمة نوع الجهاز المنزلي: تظهر فقط عند اختيار "أجهزة منزلية"، وتسمح للمدير بإضافة نوع جديد */
export function applianceSelect(productSel, current, canAdd) {
  const sel = h("select", null, h("option", { value: "" }, "اختر نوع الجهاز…"));
  const fill = list => { const keep = sel.value || current || ""; sel.replaceChildren(h("option", { value: "" }, "اختر نوع الجهاز…"), ...[...new Set([...list, ...(keep ? [keep] : [])])].map(t => h("option", { value: t }, t)), ...(canAdd ? [h("option", { value: "__new" }, "＋ إضافة نوع جديد…")] : [])); sel.value = keep; };
  fill([]); applianceTypes().then(fill).catch(() => {});
  const sync = () => { const w = sel.closest("label") || sel.parentElement; if (w) w.hidden = productSel.value !== HOME; if (productSel.value !== HOME) sel.value = ""; };
  productSel.addEventListener("change", sync); queueMicrotask(() => setTimeout(sync, 0));
  let last = "";
  sel.addEventListener("change", () => {
    if (sel.value !== "__new") { last = sel.value; return; }
    sel.value = last; const name = h("input", { placeholder: "مثال: خلاط، مكنسة، شفاط…" });
    const m = modal({ title: "إضافة نوع جهاز منزلي", body: field("اسم النوع", name), footer: [h("button", { class: "btn gold", onClick: async () => {
      const v = name.value.trim(); if (!v) return;
      try { const items = await api("PUT", "/api/appliance-types", { items: [...(await applianceTypes()), v] }); cache = items.items; fill(cache); sel.value = v; last = v; m.close(); toast("تمت إضافة النوع"); } catch (e) { toast(e.message, "err"); }
    } }, "إضافة")] });
  });
  return sel;
}

/* ───────── أعطال كل جهاز ───────── */
let faultCache = null;
export async function faults(force = false) { if (!faultCache || force) faultCache = (await api("GET", "/api/faults")).items; return faultCache; }
export const deviceKeyOf = (productType, applianceType) => productType === HOME ? (applianceType || "") : (productType || "");

/** اختيار العطل. المصدر: أعطال الجهاز المختار (المنتج/نوع الجهاز). getKey() ترجع مفتاح الجهاز الحالي */
export function faultSelect(getKey, current, canAdd, watch = []) {
  const sel = h("select", null, h("option", { value: "" }, "اختر وصف العطل…"));
  let last = current || "";
  const fill = async () => {
    const key = getKey(), list = (await faults().catch(() => [])).filter(f => f.deviceKey === key).map(f => f.name), keep = sel.value || last;
    sel.replaceChildren(h("option", { value: "" }, key ? "اختر وصف العطل…" : "اختر الجهاز أولًا…"), ...[...new Set([...list, ...(keep ? [keep] : [])])].map(t => h("option", { value: t }, t)), ...(canAdd && key ? [h("option", { value: "__new" }, "＋ إضافة عطل جديد…")] : []));
    sel.value = keep;
  };
  fill(); for (const w of watch) w.addEventListener("change", () => { last = ""; sel.value = ""; fill(); });
  sel.addEventListener("change", () => {
    if (sel.value !== "__new") { last = sel.value; return; }
    sel.value = last; const name = h("input", { placeholder: "مثال: لا تعمل / تسريب مياه" });
    const m = modal({ title: `إضافة عطل — ${getKey()}`, body: field("اسم العطل", name), footer: [h("button", { class: "btn gold", onClick: async () => {
      const v = name.value.trim(); if (!v) return;
      try { await api("POST", "/api/faults", { deviceKey: getKey(), name: v }); await faults(true); last = v; await fill(); sel.value = v; m.close(); toast("تمت إضافة العطل"); } catch (e) { toast(e.message, "err"); }
    } }, "إضافة")] });
  });
  return sel;
}

/** لوحة إدارة الأعطال (للمدير): اختر الجهاز ثم أضف/احذف أعطاله، مع لصق قائمة كاملة دفعة واحدة */
export function faultsManager() {
  const box = h("div", { class: "faults-mgr" }), list = h("div", { class: "faults-list" }), dev = h("select"), one = h("input", { placeholder: "عطل جديد…" }), bulk = h("textarea", { rows: 4, placeholder: "أو الصق عدة أعطال، كل عطل في سطر" });
  const draw = async () => {
    const all = await faults(true).catch(() => []), mine = all.filter(f => f.deviceKey === dev.value);
    list.replaceChildren(...(mine.length ? mine.map(f => h("span", { class: "fault-chip" }, f.name, h("button", { type: "button", "aria-label": "حذف", onClick: async () => { await api("DELETE", `/api/faults/${f.id}`); draw(); } }, "×"))) : [h("small", { class: "muted" }, "لا توجد أعطال لهذا الجهاز بعد")]));
  };
  const add = async () => { const names = [...bulk.value.split(/\r?\n/), one.value].map(x => x.trim()).filter(Boolean); if (!names.length) return; try { const r = await api("POST", "/api/faults", { deviceKey: dev.value, names }); one.value = bulk.value = ""; toast(`تمت إضافة ${r.added} عطل`); draw(); } catch (e) { toast(e.message, "err"); } };
  Promise.all([applianceTypes().catch(() => []), Promise.resolve()]).then(([types]) => { dev.replaceChildren(...[...types, "تكييف"].map(t => h("option", { value: t }, t))); draw(); });
  dev.addEventListener("change", draw);
  box.append(field("الجهاز", dev), list, h("div", { class: "faults-add" }, one, h("button", { class: "btn gold sm", type: "button", onClick: add }, "إضافة")), bulk);
  return box;
}
