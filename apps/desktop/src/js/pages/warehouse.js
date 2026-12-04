import { custodyTransferModal } from "./hr.js";
import { orderNo } from "../orderno.js";
import { hasPerm, h, icon, api, toast, modal, confirmBox, field, fmtDateTime, fmtNum, fmtMoney, empty, dataTable, statTile, tabs, pageHead } from "../dk.js";

const REQ_STATUS = { requested: ["بانتظار الصرف", "gold"], partially_issued: ["صُرف جزئيًا", "blue"], issued: ["تم الصرف", "green"], rejected: ["مرفوض", "red"] };
const KIND = { spare_part: "قطع غيار لبلاغ", parts: "قطع غيار لبلاغ", custody: "طلب عهدة" };
const badge = ([l, t]) => h("span", { class: `dk-pill ${t}` }, l);
const num = (v, extra = {}) => h("input", { type: "number", min: 0, value: v ?? 0, inputmode: "numeric", ...extra });

export async function warehouse(root, user) {
  const write = hasPerm(user, "warehouse_manage");
  const stats = h("div", { class: "dk-kpistrip" });
  async function refreshStats() { const s = await api("GET", "/api/wh/stats"); stats.replaceChildren(statTile("مرتجعات بانتظارك", s.pendingReturns ?? 0, "box", "blue"), statTile("طلبات مفتوحة", s.openRequests, "orders", "gold"), statTile("أصناف تحت الحد الأدنى", s.lowStock, "alert", "red"), statTile("مصروف اليوم", s.issuedToday, "box", "blue"), statTile("تالف غير مُرجَع", s.wasteOpen, "clock", "violet")); }

  /* ───── الطلبات ───── */
  async function requestsTab(box) {
    let filter = "open";
    const list = h("div"), chips = h("div", { class: "dk-seg" }, [["open", "المفتوحة"], ["issued", "المصروفة"], ["rejected", "المرفوضة"], ["all", "الكل"]].map(([v, l]) => h("button", { class: `chip ${v === filter ? "on" : ""}`, onClick: e => { filter = v; chips.querySelectorAll(".chip").forEach(c => c.classList.toggle("on", c === e.currentTarget)); load(); } }, l)));
    async function load() {
      const items = await api("GET", `/api/wh/requests?status=${filter}`);
      list.replaceChildren(items.length ? items.map(r => h("div", { class: "req-card" },
        h("div", { class: "req-head" }, h("div", null, h("b", null, `${KIND[r.kind] || r.kind} #${r.id}`), h("small", { class: "muted", style: "display:block" }, `${r.technicianName}${r.orderId ? ` · بلاغ #${orderNo(r)} (${r.customerName || ""})` : ""} · ${fmtDateTime(r.createdAt)}`)), badge(REQ_STATUS[r.status] || [r.status, "gray"])),
        r.report && h("p", { class: "muted", style: "margin:6px 0" }, r.report),
        dataTable(["الصنف", "مطلوب", "مصروف", "الرصيد بالمخزن"], r.lines.map(l => h("tr", null, h("td", null, l.itemName), h("td", { class: "num" }, l.requestedQty), h("td", { class: "num" }, l.issuedQty), h("td", { class: "num" }, l.stock == null ? h("span", { class: "dk-pill red" }, "غير مسجل") : l.stock)))),
        write && ["requested", "partially_issued"].includes(r.status) && h("div", { class: "actions", style: "margin-top:10px" }, h("button", { class: "dk-btn gold sm", onClick: () => issue(r) }, "صرف"), h("button", { class: "dk-btn danger sm", onClick: () => reject(r) }, "رفض")))) : empty("لا توجد طلبات", "ستظهر هنا طلبات الفنيين لقطع الغيار والعهدة"));
    }
    function issue(r) {
      const ins = r.lines.map(l => ({ l, el: num(Math.max(0, Math.min(l.requestedQty - l.issuedQty, l.stock ?? 0)), { max: l.requestedQty - l.issuedQty }) })), err = h("div", { class: "form-error", hidden: true });
      const m = modal({ title: `صرف الطلب #${r.id}`, subtitle: r.technicianName, body: h("div", null, err, ins.map(({ l, el }) => h("div", { class: "part-row" }, h("div", { class: "grow" }, h("b", null, l.itemName), h("small", { class: "muted", style: "display:block" }, `المتبقي ${l.requestedQty - l.issuedQty} · الرصيد ${l.stock ?? "غير مسجل"}`)), h("div", { style: "width:100px" }, el)))),
        footer: [h("button", { class: "dk-btn ghost", onClick: () => m.close() }, "إلغاء"), h("button", { class: "dk-btn gold", onClick: async e => { const _btn = e.currentTarget; _btn.disabled = true; err.hidden = true; try { await api("POST", `/api/wh/requests/${r.id}/issue`, { lines: ins.filter(x => Number(x.el.value) > 0).map(x => ({ lineId: x.l.id, qty: Number(x.el.value) })) }); toast("تم الصرف"); m.close(); load(); refreshStats(); } catch (x) { err.textContent = x.message; err.hidden = false; _btn.disabled = false; } } }, "تأكيد الصرف")] });
    }
    function reject(r) {
      const why = h("textarea", { placeholder: "سبب الرفض (يظهر للفني)" }), err = h("div", { class: "form-error", hidden: true });
      const m = modal({ title: `رفض الطلب #${r.id}`, body: h("div", null, err, field("السبب", why)), footer: [h("button", { class: "dk-btn ghost", onClick: () => m.close() }, "إلغاء"), h("button", { class: "dk-btn danger", onClick: async () => { try { await api("POST", `/api/wh/requests/${r.id}/reject`, { reason: why.value }); toast("تم الرفض"); m.close(); load(); refreshStats(); } catch (x) { err.textContent = x.message; err.hidden = false; } } }, "رفض الطلب")] });
    }
    box.replaceChildren(chips, list); await load();
  }

  /* ───── المخزون ───── */
  async function itemsTab(box) {
    const search = h("input", { type: "search", placeholder: "بحث بالاسم أو الكود" }), tbody = h("tbody"), fBrand = h("select", null), fType = h("select", null);
    let items = await api("GET", "/api/wh/items");
    const fill = (sel, key, all) => { const cur = sel.value, vals = [...new Set(items.map(i => i[key]).filter(Boolean))].sort(); sel.replaceChildren(h("option", { value: "" }, all), ...vals.map(v => h("option", { value: v }, v))); sel.value = vals.includes(cur) ? cur : ""; };
    const quick = async (i, d) => { try { await api("POST", `/api/wh/items/${i.id}/adjust`, { delta: d, reason: d > 0 ? "إضافة سريعة" : "خصم سريع" }); await reload(); } catch (x) { toast(x.message, "err"); } };
    const draw = () => { fill(fBrand, "brand", "كل الماركات"); fill(fType, "deviceType", "كل الأجهزة"); const t = search.value.trim().toLowerCase(); const rows = items.filter(i => (!t || i.name.toLowerCase().includes(t) || (i.sku || "").toLowerCase().includes(t) || (i.partCode || "").toLowerCase().includes(t)) && (!fBrand.value || i.brand === fBrand.value) && (!fType.value || i.deviceType === fType.value)).map(i => h("tr", { class: i.active ? "" : "off" },
      h("td", null, h("b", null, i.name), h("small", null, [i.partCode, i.sku].filter(Boolean).join(" · "))), h("td", null, i.brand || "—"), h("td", null, i.deviceType || "—"), h("td", null, i.warehouse || "—"), h("td", { class: "num" }, write ? h("span", { class: "qty-ctl" }, h("button", { class: "dk-btn sm", type: "button", "aria-label": "خصم 1", onClick: () => quick(i, -1) }, "−"), h("b", null, fmtNum(i.quantity)), h("button", { class: "dk-btn sm", type: "button", "aria-label": "إضافة 1", onClick: () => quick(i, 1) }, "+")) : h("b", null, fmtNum(i.quantity)), " ", h("small", { style: "display:inline" }, i.unit)), h("td", { class: "num" }, i.minQuantity), h("td", { class: "num" }, fmtMoney(i.unitPrice)),
      h("td", null, !i.active ? h("span", { class: "dk-pill gray" }, "موقوف") : i.low ? h("span", { class: "dk-pill red" }, "منخفض") : h("span", { class: "dk-pill green" }, "متوفر")),
      write && h("td", null, h("div", { class: "actions" }, h("button", { class: "dk-btn sm", onClick: () => adjust(i) }, "جرد / كمية"), h("button", { class: "dk-btn sm", onClick: () => edit(i) }, "بيانات")))));
      tbody.replaceChildren(...(rows.length ? rows : [h("tr", null, h("td", { colspan: 10 }, empty("لا توجد أصناف", "أضف أول صنف من زر «صنف جديد»")))])); };
    const reload = async () => { items = await api("GET", "/api/wh/items"); draw(); refreshStats(); };
    search.addEventListener("input", draw); fBrand.addEventListener("change", draw); fType.addEventListener("change", draw);
    function adjust(i) {
      const mode = h("select", null, h("option", { value: "delta" }, "إضافة / خصم (+/−)"), h("option", { value: "set" }, "تحديد الكمية الفعلية (جرد)")), val = h("input", { type: "number", value: 0, inputmode: "numeric" }), why = h("input", { placeholder: "سبب التعديل (مثال: توريد جديد، جرد)" }), err = h("div", { class: "form-error", hidden: true });
      const m = modal({ title: `تعديل كمية: ${i.name}`, subtitle: `الرصيد الحالي ${i.quantity}`, body: h("div", null, err, h("div", { class: "form-grid" }, field("نوع التعديل", mode), field("القيمة", val), field("السبب", why, { wide: true }))), footer: [h("button", { class: "dk-btn ghost", onClick: () => m.close() }, "إلغاء"), h("button", { class: "dk-btn gold", onClick: async () => { try { await api("POST", `/api/wh/items/${i.id}/adjust`, { [mode.value]: Number(val.value), reason: why.value }); toast("تم التعديل"); m.close(); reload(); } catch (x) { err.textContent = x.message; err.hidden = false; } } }, "حفظ")] });
    }
    function edit(i) {
      const f = { name: h("input", { value: i?.name || "" }), sku: h("input", { value: i?.sku || "" }), unit: h("input", { value: i?.unit || "قطعة" }), quantity: num(0), minQuantity: num(i?.minQuantity ?? 1), unitPrice: num(i?.unitPrice ?? 0, { step: "0.01" }), partCode: h("input", { value: i?.partCode || "" }), brand: h("input", { value: i?.brand || "", list: "wh-brands" }), deviceType: h("input", { value: i?.deviceType || "", list: "wh-types" }), warehouse: h("input", { value: i?.warehouse || "", placeholder: "مثال: مخزن LG" }) }, err = h("div", { class: "form-error", hidden: true });
      const act = i && h("label", { class: "check", style: "align-self:end" }, h("input", { type: "checkbox", checked: i.active, id: "wh-active" }), "الصنف نشط");
      const m = modal({ title: i ? "بيانات الصنف" : "صنف جديد", body: h("div", null, err, h("div", { class: "form-grid" }, field("اسم الصنف *", f.name), field("كود القطعة", f.partCode), field("كود المصنّع", f.sku), field("الماركة", f.brand), field("نوع الجهاز", f.deviceType), field("المخزن", f.warehouse), field("الوحدة", f.unit), !i && field("الكمية الافتتاحية", f.quantity), field("الحد الأدنى للتنبيه", f.minQuantity), field("سعر الوحدة", f.unitPrice), act), h("datalist", { id: "wh-brands" }, ...[...new Set(items.map(x => x.brand).filter(Boolean))].map(v => h("option", { value: v }))), h("datalist", { id: "wh-types" }, ...[...new Set(items.map(x => x.deviceType).filter(Boolean))].map(v => h("option", { value: v })))),
        footer: [h("button", { class: "dk-btn ghost", onClick: () => m.close() }, "إلغاء"), h("button", { class: "dk-btn gold", onClick: async () => { const b = Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value])); try { if (i) { delete b.quantity; b.active = m.box.querySelector("#wh-active").checked; await api("PATCH", `/api/wh/items/${i.id}`, b); } else await api("POST", "/api/wh/items", b); toast("تم الحفظ"); m.close(); reload(); } catch (x) { err.textContent = x.message; err.hidden = false; } } }, "حفظ")] });
    }
    box.replaceChildren(h("div", { class: "dk-toolbar" }, h("div", { class: "dk-search" }, icon("search", 17), search), write && h("button", { class: "dk-btn gold", onClick: () => edit(null) }, icon("plus", 16), "صنف جديد")),
      h("div", { class: "table-wrap" }, h("table", { class: "tbl" }, h("thead", null, h("tr", null, ["الصنف / الكود", "الماركة", "الجهاز", "المخزن", "الرصيد", "الحد الأدنى", "السعر", "الحالة", write ? "إجراءات" : ""].map(t => h("th", null, t)))), tbody))); draw();
  }

  /* ───── العهدة ───── */
  async function custodyTab(box) {
    const list = await api("GET", "/api/wh/custody");
    const by = {}; list.forEach(c => (by[c.technicianName] ||= []).push(c));
    const techs = (await api("GET", "/api/accounts").catch(() => [])).filter(a => a.role === "technician" && !a.disabled);
    function adjust() {
      const t = h("select", null, techs.map(a => h("option", { value: a.id }, a.displayName))), item = h("input", { placeholder: "اسم الصنف" }), v = h("input", { type: "number", value: 0 }), mode = h("select", null, h("option", { value: "delta" }, "إضافة / خصم"), h("option", { value: "set" }, "تحديد الرصيد")), why = h("input", { placeholder: "السبب" }), err = h("div", { class: "form-error", hidden: true });
      const m = modal({ title: "تعديل عهدة فني", body: h("div", null, err, h("div", { class: "form-grid" }, field("الفني", t), field("الصنف", item), field("النوع", mode), field("القيمة", v), field("السبب", why, { wide: true }))), footer: [h("button", { class: "dk-btn ghost", onClick: () => m.close() }, "إلغاء"), h("button", { class: "dk-btn gold", onClick: async () => { try { await api("POST", "/api/wh/custody/adjust", { technicianId: Number(t.value), itemName: item.value, [mode.value]: Number(v.value), reason: why.value }); toast("تم التعديل"); m.close(); custodyTab(box); } catch (x) { err.textContent = x.message; err.hidden = false; } } }, "حفظ")] });
    }
    box.replaceChildren((write || hasPerm(user, "custody_transfer")) && h("div", { class: "dk-toolbar" }, write && h("button", { class: "dk-btn", onClick: adjust }, "تعديل عهدة يدويًا"), hasPerm(user, "custody_transfer") && h("button", { class: "dk-btn gold", onClick: () => custodyTransferModal(() => custodyTab(box)) }, "تحويل عهدة بين فنيين")), Object.keys(by).length ? h("div", { class: "dk-cols" }, Object.entries(by).map(([n, rows]) => h("section", { class: "dk-panel" }, h("div", { class: "dk-panel-head" }, h("h3", null, n)), h("div", { class: "dk-panel-body" }, rows.map(c => h("div", { class: "dk-row" }, h("div", null, h("b", null, c.itemName), h("small", { class: "muted", style: "display:block" }, [c.brand, c.deviceType, c.partCode].filter(Boolean).join(" · "))), h("span", { class: "dk-pill gold num" }, `${c.quantity} ${c.unit || ""}`))))))) : empty("لا توجد عهدة مع الفنيين", "تُصرف العهدة بعد موافقتك على طلب العهدة"));
  }

  /* ───── سجل الصرف ───── */
  async function logsTab(box) {
    const logs = await api("GET", "/api/wh/issue-logs"), KL = { issue: "قطع لبلاغ", parts: "قطع لبلاغ", custody_issue: "صرف عهدة", custody_use: "استهلاك عهدة" };
    function ret(l) {
      const left = l.quantity - l.returnedQty, v = num(left, { max: left, min: 1 }), err = h("div", { class: "form-error", hidden: true });
      const m = modal({ title: `إرجاع للمخزن: ${l.itemName}`, subtitle: `المتاح للإرجاع ${left}`, body: h("div", null, err, field("الكمية", v)), footer: [h("button", { class: "dk-btn ghost", onClick: () => m.close() }, "إلغاء"), h("button", { class: "dk-btn gold", onClick: async () => { try { await api("POST", `/api/wh/issue-logs/${l.id}/return`, { qty: Number(v.value) }); toast("تم الإرجاع"); m.close(); logsTab(box); refreshStats(); } catch (x) { err.textContent = x.message; err.hidden = false; } } }, "إرجاع")] });
    }
    box.replaceChildren(logs.length ? dataTable(["التاريخ", "النوع", "الصنف", "الكمية", "مُرجَع", "الفني", "بلاغ", "التكلفة", ""], logs.map(l => h("tr", null, h("td", null, fmtDateTime(l.issuedAt)), h("td", null, KL[l.kind] || l.kind), h("td", null, l.itemName), h("td", { class: "num" }, l.quantity), h("td", { class: "num" }, l.returnedQty || "—"), h("td", null, l.technicianName), h("td", { class: "num" }, l.orderId ? `#${orderNo(l)}` : "—"), h("td", { class: "num" }, fmtMoney(l.totalCost)), h("td", null, write && l.kind !== "custody_use" && l.quantity > l.returnedQty && h("button", { class: "dk-btn sm", onClick: () => ret(l) }, "إرجاع"))))) : empty("لا توجد حركات صرف بعد"));
  }


  /* ───── مرتجعات الفنيين (تسليم تالف / إرجاع عهدة) ───── */
  async function returnsTab(box) {
    const rs = await api("GET", "/api/wh/returns");
    const done = (fn, ok) => async () => { try { await fn(); toast(ok); returnsTab(box); refreshStats(); } catch (x) { toast(x.message, "err"); } };
    const rej = r => { const why = h("input", { placeholder: "سبب الرفض" }); const m = modal({ title: "رفض الطلب", body: field("السبب", why), footer: [h("button", { class: "dk-btn ghost", onClick: () => m.close() }, "إلغاء"), h("button", { class: "dk-btn danger", onClick: async () => { try { await api("POST", `/api/wh/returns/${r.id}/reject`, { reason: why.value }); m.close(); toast("تم الرفض"); returnsTab(box); refreshStats(); } catch (x) { toast(x.message, "err"); } } }, "رفض")] }); };
    box.replaceChildren(rs.length ? dataTable(["التاريخ", "الفني", "النوع", "الصنف", "الكمية", ""], rs.map(r => h("tr", null, h("td", null, fmtDateTime(r.createdAt)), h("td", null, r.technicianName), h("td", null, r.kind === "custody" ? "إرجاع عهدة" : "تسليم تالف"), h("td", null, r.itemName), h("td", { class: "num" }, r.quantity), h("td", null, write && h("div", { class: "actions" }, h("button", { class: "dk-btn gold sm", onClick: done(() => api("POST", `/api/wh/returns/${r.id}/receive`, {}), "تم الاستلام وخُصم من رصيد الفني") }, "استلام"), h("button", { class: "dk-btn danger sm", onClick: () => rej(r) }, "رفض")))))) : empty("لا توجد طلبات تسليم معلقة", "تظهر هنا طلبات الفنيين لتسليم التالف أو إرجاع العهدة"));
  }

  /* ───── التالف ───── */
  async function wasteTab(box) {
    const w = await api("GET", "/api/wh/waste");
    function ret(x) {
      const left = x.quantity - x.returnedQty, v = num(left, { max: left, min: 1 }), err = h("div", { class: "form-error", hidden: true });
      const m = modal({ title: `استلام تالف: ${x.itemName}`, body: h("div", null, err, field("الكمية المستلمة", v)), footer: [h("button", { class: "dk-btn ghost", onClick: () => m.close() }, "إلغاء"), h("button", { class: "dk-btn gold", onClick: async () => { try { await api("POST", `/api/wh/waste/${x.id}/return`, { qty: Number(v.value) }); toast("تم الاستلام"); m.close(); wasteTab(box); refreshStats(); } catch (y) { err.textContent = y.message; err.hidden = false; } } }, "تأكيد")] });
    }
    box.replaceChildren(w.length ? dataTable(["التاريخ", "الصنف", "الكمية", "المُستلَم", "الفني", "بلاغ", "ملاحظات", ""], w.map(x => h("tr", null, h("td", null, fmtDateTime(x.createdAt)), h("td", null, x.itemName), h("td", { class: "num" }, x.quantity), h("td", { class: "num" }, x.returnedQty), h("td", null, x.technicianName), h("td", { class: "num" }, x.orderId ? `#${orderNo(x)}` : "—"), h("td", { class: "cell-trunc" }, x.notes || "—"), h("td", null, write && x.quantity > x.returnedQty && h("button", { class: "dk-btn sm", onClick: () => ret(x) }, "استلام"))))) : empty("لا يوجد تالف مسجّل"));
  }

  root.replaceChildren(h("div", { class: "dk-page" }, pageHead("المستودع", "المخازن والعهدة", "المخزون وطلبات الفنيين والعهدة والتالف مترابطة مع البلاغات."), stats,
    h("section", { class: "dk-panel" }, h("div", { class: "dk-panel-body" }, tabs([{ id: "req", label: "الطلبات", render: requestsTab }, { id: "items", label: "المخزون", render: itemsTab }, { id: "returns", label: "مرتجعات الفنيين", render: returnsTab }, { id: "stocktake", label: "الجرد والنواقص", render: b => b.replaceChildren(empty("جرد المخزون والنواقص", "قارن الرصيد الفعلي بالنظام وسجّل فروق الجرد، وتابع الأصناف الناقصة."), h("div", { class: "actions", style: "justify-content:center" }, h("button", { class: "dk-btn gold", type: "button", onClick: () => { location.hash = "#/stock"; } }, "فتح الجرد والنواقص"))) }, { id: "custody", label: "عهدة الفنيين", render: custodyTab }, { id: "logs", label: "سجل الصرف", render: logsTab }, { id: "waste", label: "التالف", render: wasteTab }])))));
  refreshStats().catch(() => {});
}
