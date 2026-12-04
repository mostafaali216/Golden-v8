import { h, api, modal, field, toast, empty, pageHead, tabs, confirmBox, hasPerm, fmtMoney, fmtNum, fmtDateTime, icon, statTile, monthField, downloadApi } from "../ui.js";

const wrap = (...k) => h("div", { class: "dk-page gk-page" }, ...k);
const today = () => new Date().toISOString().slice(0, 10);
const ago = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
const num = v => fmtMoney(v);

const bars = (rows, label, value, fmt = num) => { const max = Math.max(1, ...rows.map(r => Math.abs(value(r)))); return h("div", { class: "bars" }, rows.map(r => { const v = value(r), el = h("i"); el.style.width = Math.round(Math.abs(v) / max * 100) + "%"; return h("div", { class: `bar-row ${v < 0 ? "neg" : ""}` }, h("span", null, label(r)), h("div", { class: "bar-track" }, el), h("b", null, fmt(v))); })); };
const table = (head, rows) => h("div", { class: "table-wrap" }, h("table", { class: "tbl" }, h("thead", null, h("tr", null, head.map(x => h("th", null, x)))), h("tbody", null, rows.map(r => h("tr", null, r.map(c => h("td", null, c)))))));

/** التحليلات: ربحية + أعطال + تقييمات + تعذر الزيارات + عمولات */
export async function analyticsPage(root, user) {
  let from = ago(29), to = today(), data = null; const body = h("div");
  const fIn = h("input", { type: "date", value: from, "aria-label": "من" }), tIn = h("input", { type: "date", value: to, "aria-label": "إلى" });
  async function load() { from = fIn.value || from; to = tIn.value || to; body.replaceChildren(h("div", { class: "boot" }, h("span", { class: "spinner" }))); try { data = await api("GET", `/api/reports/analytics?from=${from}&to=${to}`); draw(); } catch (e) { body.replaceChildren(h("div", { class: "form-error" }, e.message)); } }
  function draw() {
    const d = data, t = d.totals;
    const defs = [
      { id: "p", label: "الربحية", render: b => b.replaceChildren(
        h("div", { class: "stats" }, statTile("الإيراد", num(t.revenue), "finance", "green", true), statTile("تكلفة القطع", num(t.parts), "box", "red", true), statTile("أجور وعمولات", num(t.techPay + t.commission), "team", "blue", true), statTile("صافي الربح", num(t.profit), "chart", t.profit >= 0 ? "gold" : "red", true)),
        h("p", { class: "muted" }, `${fmtNum(t.visits)} زيارة مكتملة · ${fmtNum(d.orders)} بلاغ جديد · مصروفات فنيين معتمدة ${num(t.techExpenses)}`),
        h("section", { class: "card" }, h("h3", null, "ربح كل فني"), d.byTech.length ? bars(d.byTech, r => r.name, r => r.profit) : empty("لا بيانات")),
        h("section", { class: "card" }, h("h3", null, "ربح كل نوع جهاز"), d.byDevice.length ? bars(d.byDevice, r => `${r.name} (${r.visits})`, r => r.profit) : empty("لا بيانات")),
        d.byMonth.length > 1 && h("section", { class: "card" }, h("h3", null, "حسب الشهر"), table(["الشهر", "زيارات", "إيراد", "ربح"], d.byMonth.map(r => [r.name, r.visits, num(r.revenue), num(r.profit)]))),
        h("section", { class: "card" }, h("h3", null, "تفصيل الفنيين"), table(["الفني", "زيارات", "إيراد", "قطع", "أجر", "عمولة", "ربح"], d.byTech.map(r => [r.name, r.visits, num(r.revenue), num(r.parts), num(r.techPay), num(r.commission), num(r.profit)])))) },
      { id: "f", label: "أكثر الأعطال", render: b => b.replaceChildren(d.faults.length ? h("section", { class: "card" }, bars(d.faults, r => `${r.name} — ${r.topDevice}`, r => r.count, fmtNum)) : empty("لا أعطال مسجلة في الفترة", "يتم احتسابها من العطل الفعلي في الزيارات المكتملة")) },
      { id: "r", label: "التقييمات", render: b => b.replaceChildren(d.ratings.length ? h("section", { class: "card" }, table(["الفني", "عدد التقييمات", "المتوسط", "منخفض (≤2)"], d.ratings.map(r => [r.name, r.count, `${r.avg} ★`, r.low ? h("span", { class: "badge red" }, r.low) : "0"]))) : empty("لا تقييمات في الفترة")) },
      { id: "i", label: "أسباب التعذر", render: b => b.replaceChildren(d.incidents.length ? h("section", { class: "card" }, bars(d.incidents, r => r.label, r => r.count, fmtNum)) : empty("لا حالات تعذر مسجلة")) },
      { id: "c", label: "العمولات", render: b => commissionsTab(b, user) },
    ];
    body.replaceChildren(tabs(defs, "p"));
  }
  const exportBtn = hasPerm(user, "finance_manage") && h("button", { class: "btn", type: "button", onClick: async e => { const b = e.currentTarget; b.disabled = true; try { const r = await api("POST", "/api/reports/scheduled/run", { from, to }); await downloadApi(`/api/reports/scheduled/${r.id}/xlsx`, `golden-report-${from}_${to}.xlsx`); } catch (er) { toast(er.message, "err"); } b.disabled = false; } }, icon("export", 16), "تصدير Excel");
  root.replaceChildren(wrap(pageHead("المالية", "التحليلات والربحية", "الإيراد والتكلفة والعمولات والأعطال والتقييمات", exportBtn), h("div", { class: "toolbar" }, h("label", { class: "inline" }, "من ", fIn), h("label", { class: "inline" }, "إلى ", tIn), h("button", { class: "btn gold", type: "button", onClick: load }, "تحديث")), body)); await load();
}
async function commissionsTab(b, user) {
  let month = new Date().toISOString().slice(0, 7); const list = h("div");
  async function load() {
    const d = await api("GET", `/api/finance/commissions?month=${month}`), can = hasPerm(user, "finance_manage");
    list.replaceChildren(table(["الفني", "النسبة", "زيارات", "الإيراد", "العمولة", "مصروفات معتمدة", ""], d.rows.map(r => [r.name, `${r.pct}%`, r.visits, num(r.revenue), h("b", null, num(r.commission)), num(r.approvedExpenses), can ? h("button", { class: "btn sm", type: "button", onClick: () => { const p = h("input", { type: "number", min: 0, max: 50, step: 0.5, value: r.pct }); const m = modal({ title: `نسبة عمولة ${r.name}`, body: field("النسبة % من إيراد الزيارات المكتملة", p), footer: h("button", { class: "btn gold", type: "button", onClick: async () => { try { await api("PUT", `/api/finance/commission/${r.id}`, { pct: p.value }); toast("تم الحفظ"); m.close(); load(); } catch (e) { toast(e.message, "err"); } } }, "حفظ") }); } }, "تعديل") : ""])));
  }
  b.replaceChildren(h("p", { class: "muted" }, "العمولة = نسبة من إيراد الزيارات المكتملة في الشهر. تُصرف عبر الخزنة/الخصومات الحالية."), h("div", { class: "toolbar" }, monthField(month, v => { month = v; load(); })), list); await load();
}

/** اعتماد مصروفات الفنيين */
export async function expensesPage(root, user) {
  let st = "pending"; const list = h("div", { class: "leave-list" }), can = hasPerm(user, "finance_manage");
  const SL = { pending: ["بانتظار الاعتماد", "gold"], approved: ["معتمد", "green"], rejected: ["مرفوض", "red"] };
  async function load() {
    const l = await api("GET", `/api/tech-expenses?status=${st}`);
    list.replaceChildren(...(l.length ? l.map(e => h("div", { class: "leave-row" }, h("div", { class: "leave-main" }, h("b", null, `${e.technician} — ${e.title}`), h("span", null, num(e.amount)), h("small", null, `${e.category} · ${fmtDateTime(e.at)}${e.note ? ` — ${e.note}` : ""}`)), h("div", { class: "actions" }, e.hasReceipt && h("a", { class: "btn sm", href: `/api/tech-expenses/${e.id}/receipt`, target: "_blank", rel: "noopener", onClick: async ev => { ev.preventDefault(); try { const { mediaBlobUrl } = await import("../ui.js"); window.open(await mediaBlobUrl(`/api/tech-expenses/${e.id}/receipt`), "_blank", "noopener"); } catch { toast("تعذر فتح الإيصال", "err"); } } }, "الإيصال"), e.status === "pending" && can ? [h("button", { class: "btn sm gold", type: "button", onClick: () => decide(e, true) }, "اعتماد"), h("button", { class: "btn sm danger", type: "button", onClick: () => decide(e, false) }, "رفض")] : h("span", { class: `badge ${SL[e.status][1]}` }, SL[e.status][0])))) : [empty("لا توجد مصروفات")]));
  }
  function decide(e, approve) { const note = h("input", { placeholder: approve ? "ملاحظة (اختياري)" : "سبب الرفض" }); const m = modal({ title: approve ? "اعتماد المصروف" : "رفض المصروف", subtitle: `${e.technician} — ${num(e.amount)}`, body: field("ملاحظة", note), footer: h("button", { class: `btn ${approve ? "gold" : "danger"}`, type: "button", onClick: async () => { try { await api("POST", `/api/tech-expenses/${e.id}/decision`, { approve, note: note.value }); toast("تم"); m.close(); load(); } catch (er) { toast(er.message, "err"); } } }, approve ? "اعتماد" : "رفض") }); }
  const chips = h("div", { class: "chips" }, Object.entries({ pending: "بانتظار الاعتماد", approved: "معتمدة", rejected: "مرفوضة" }).map(([k, v]) => h("button", { class: `chip ${k === st ? "on" : ""}`, type: "button", onClick: e => { st = k; chips.querySelectorAll(".chip").forEach(c => c.classList.remove("on")); e.currentTarget.classList.add("on"); load(); } }, v)));
  root.replaceChildren(wrap(pageHead("المالية", "مصروفات الفنيين", "المصروفات التي يرفعها الفنيون بإيصالاتها — المعتمد منها يدخل مصروفات الشركة"), chips, list)); await load();
}

/** المخزون: النواقص + الجرد الدوري */
export async function stockPage(root, user) {
  const can = hasPerm(user, "warehouse_manage");
  const defs = [
    { id: "low", label: "النواقص", render: async b => { const l = await api("GET", "/api/wh/low-stock"); b.replaceChildren(l.length ? table(["الصنف", "المتاح", "الحد الأدنى", "المقترح طلبه"], l.map(r => [r.name, h("b", { class: r.quantity === 0 ? "txt-red" : "" }, `${r.quantity} ${r.unit}`), r.min, h("span", { class: "badge gold" }, `+${r.suggested}`)])) : empty("لا نواقص", "كل الأصناف فوق الحد الأدنى")); } },
    { id: "take", label: "الجرد", render: async b => {
      const l = await api("GET", "/api/wh/stocktakes"), open = l.find(x => x.status === "open");
      b.replaceChildren(can && !open && h("button", { class: "btn gold", type: "button", onClick: async () => { try { const r = await api("POST", "/api/wh/stocktakes", {}); toast("بدأ الجرد"); sheet(r.id); } catch (e) { toast(e.message, "err"); } } }, icon("plus", 16), "بدء جرد جديد"),
        h("div", { class: "leave-list" }, l.map(s => h("button", { class: "leave-row doc-card", type: "button", onClick: () => sheet(s.id) }, h("div", { class: "leave-main" }, h("b", null, `جرد #${s.id}`), h("span", { class: `badge ${s.status === "open" ? "gold" : "green"}` }, s.status === "open" ? "مفتوح" : s.applied ? "أُغلق وسُوّي" : "أُغلق"), h("small", null, `${s.by || ""} · ${fmtDateTime(s.at)}`))))));
    } },
  ];
  async function sheet(id) {
    const d = await api("GET", `/api/wh/stocktakes/${id}`), edit = d.status === "open" && can, ins = new Map();
    const row = l => { const i = h("input", { type: "number", min: 0, value: l.counted ?? "", disabled: !edit, "aria-label": `الكمية الفعلية ${l.name}`, onInput: e => { ins.set(l.id, e.currentTarget.value); diff.textContent = i.value === "" ? "" : String(Number(i.value) - l.system); } }), diff = h("b", { class: "st-diff" }, l.counted != null ? String(l.counted - l.system) : ""); return h("tr", null, h("td", null, l.name), h("td", null, l.system), h("td", null, i), h("td", null, diff)); };
    const save = async () => { await api("PUT", `/api/wh/stocktakes/${id}/lines`, { lines: [...ins].map(([k, v]) => ({ id: k, counted: v === "" ? null : Number(v) })) }); ins.clear(); };
    const m = modal({ title: `جرد #${id}`, subtitle: d.status === "open" ? "اكتب الكمية الفعلية لكل صنف" : "جرد مغلق", wide: true, body: h("div", { class: "table-wrap" }, h("table", { class: "tbl" }, h("thead", null, h("tr", null, ["الصنف", "بالنظام", "الفعلي", "الفرق"].map(x => h("th", null, x)))), h("tbody", null, d.lines.map(row)))),
      footer: edit ? h("div", { class: "actions" }, h("button", { class: "btn", type: "button", onClick: async () => { try { await save(); toast("تم الحفظ"); } catch (e) { toast(e.message, "err"); } } }, "حفظ مؤقتًا"), h("button", { class: "btn gold", type: "button", onClick: async () => { if (!await confirmBox("إغلاق الجرد وتسوية الكميات بالنظام حسب العد الفعلي؟", { okText: "إغلاق وتسوية" })) return; try { await save(); const r = await api("POST", `/api/wh/stocktakes/${id}/close`, { apply: true }); toast(`تمت تسوية ${r.adjusted} صنف`); m.close(); root.firstChild && stockPage(root, user); } catch (e) { toast(e.message, "err"); } } }, "إغلاق وتسوية")) : null });
  }
  root.replaceChildren(wrap(pageHead("المخازن", "النواقص والجرد", "تنبيه الحد الأدنى + جرد دوري بتسوية الفروق"), tabs(defs, "low")));
}
