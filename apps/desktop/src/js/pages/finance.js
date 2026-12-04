import { priceListTab } from "../pricelist.js";
import { hasPerm, h, icon, api, toast, modal, confirmBox, field, fmtDateTime, fmtNum, fmtMoney, empty, dataTable, statTile, tabs, monthField, thisMonth, pageHead, toCsvDownload } from "../dk.js";

const KINDS = { income: "إيراد", expense: "مصروف", withdrawal: "سحب", advance: "سلفة" };
const ROLE = { technician: "فني", follower: "متابع", accountant: "محاسب", warehouse: "مخزن", supervisor: "مشرف", partner: "شريك" };
const PRICE_LABEL = { installation: "تركيب", maintenance: "صيانة", needs_parts: "زيارة قطع غيار" }, GROUP = { appliance: "أجهزة منزلية", ac: "تكييف" }, SIDE = { company: "سعر الشركة (إيراد)", technician: "أجر الفني" };

export async function finance(root, user) {
  const write = hasPerm(user, "finance_manage"), admin = user.role === "admin";
  let month = thisMonth();
  const monthBox = h("div"); const body = h("div");
  const monthSel = monthField(month, v => { month = v; render(); });

  const amountIn = (v = "") => h("input", { type: "number", min: 0, step: "0.01", value: v, inputmode: "decimal" });
  function form(title, fields, submit, okText = "حفظ") {
    const err = h("div", { class: "form-error", hidden: true }), m = modal({ title, body: h("div", null, err, h("div", { class: "form-grid" }, fields)), footer: [h("button", { class: "dk-btn ghost", onClick: () => m.close() }, "إلغاء"), h("button", { class: "dk-btn gold", onClick: async e => { const _btn = e.currentTarget; _btn.disabled = true; err.hidden = true; try { await submit(); m.close(); render(); } catch (x) { err.textContent = x.message; err.hidden = false; _btn.disabled = false; } } }, okText)] });
  }
  const techSelect = async () => { const s = h("select", null, h("option", { value: "" }, "اختر الموظف…")); (await api("GET", "/api/accounts")).filter(a => a.role !== "admin" && !a.disabled).forEach(a => s.append(h("option", { value: a.id }, `${a.displayName} (${ROLE[a.role] || a.role})`))); return s; };

  /* الملخص */
  async function summary(box) {
    const s = await api("GET", "/api/finance/summary?month=" + month);
    box.replaceChildren(h("div", { class: "dk-kpistrip" }, statTile("إجمالي الإيرادات", s.income, "dashboard", "green", true), statTile("المصروفات", s.expenses, "clock", "red", true), statTile("تكلفة المرتبات", s.payrollCost, "team", "violet", true), statTile("صافي الشهر", s.net, "check", s.net >= 0 ? "gold" : "red", true), statTile("رصيد الخزنة الحالي", s.cashBalance, "box", "blue", true)),
      h("div", { class: "dk-cols" }, h("section", { class: "dk-panel" }, h("div", { class: "dk-panel-head" }, h("h3", null, "تفصيل الإيراد")), h("div", { class: "dk-panel-body" }, [["مستحقات الشركة من الزيارات", s.companyRevenue], ["مبالغ حصّلها الفنيون من العملاء", s.customerCharges], ["إيرادات نقدية أخرى", s.cashIncome]].map(([l, v]) => h("div", { class: "dk-row" }, h("span", null, l), h("b", { class: "num" }, `${fmtMoney(v)} جنيه`))))),
        h("section", { class: "dk-panel" }, h("div", { class: "dk-panel-head" }, h("h3", null, "الحركات الأخرى")), h("div", { class: "dk-panel-body" }, [["مسحوبات", s.withdrawals], ["سلف معتمدة", s.advances]].map(([l, v]) => h("div", { class: "dk-row" }, h("span", null, l), h("b", { class: "num" }, `${fmtMoney(v)} جنيه`)))))));
  }
  /* المرتبات */
  async function payroll(box) {
    const { rows } = await api("GET", "/api/finance/payroll?month=" + month);
    box.replaceChildren(h("div", { class: "dk-toolbar" }, h("button", { class: "dk-btn", onClick: () => toCsvDownload(`payroll-${month}.csv`, [["الاسم", "الدور", "الأساسي", "زيارات منجزة", "زيارات قطع", "مكررة", "المستحق", "خصم تكرار", "خصومات", "سلف", "الصافي"], ...rows.map(r => [r.name, ROLE[r.role] || r.role, r.baseSalary, r.completed, r.needsParts, r.repeats, r.earned, r.repeatDeduction, r.deductions, r.advances, r.net])]) }, "تصدير CSV")),
      rows.length ? dataTable(["الموظف", "الأساسي", "منجزة", "قطع", "مكررة", "مستحق الزيارات", "خصم التكرار", "خصومات", "سلف", "الصافي"], rows.map(r => h("tr", null, h("td", null, h("b", null, r.name), h("small", null, ROLE[r.role] || r.role)), h("td", { class: "num" }, fmtMoney(r.baseSalary)), h("td", { class: "num" }, r.completed), h("td", { class: "num" }, r.needsParts), h("td", { class: "num" }, r.repeats || "—"), h("td", { class: "num" }, fmtMoney(r.earned)), h("td", { class: "num" }, r.repeatDeduction ? `−${fmtMoney(r.repeatDeduction)}` : "—"), h("td", { class: "num" }, r.deductions ? `−${fmtMoney(r.deductions)}` : "—"), h("td", { class: "num" }, r.advances ? `−${fmtMoney(r.advances)}` : "—"), h("td", { class: "num" }, h("b", null, fmtMoney(r.net)))))) : empty("لا يوجد موظفون"));
  }
  /* المصروفات */
  async function expenses(box) {
    const list = await api("GET", "/api/finance/expenses?month=" + month);
    box.replaceChildren(write && h("div", { class: "dk-toolbar" }, h("button", { class: "dk-btn gold", onClick: () => { const t = h("input", { placeholder: "مثال: إيجار، كهرباء" }), a = amountIn(), c = h("input", { placeholder: "تصنيف" }), n = h("input"); form("مصروف جديد", [field("البند *", t), field("المبلغ *", a), field("التصنيف", c), field("ملاحظات", n)], () => api("POST", "/api/finance/expenses", { title: t.value, amount: a.value, category: c.value, notes: n.value })); } }, icon("plus", 16), "مصروف جديد")),
      list.length ? dataTable(["التاريخ", "البند", "التصنيف", "المبلغ", "بواسطة", ""], list.map(e => h("tr", null, h("td", null, fmtDateTime(e.createdAt)), h("td", null, h("b", null, e.title), h("small", null, e.notes || "")), h("td", null, e.category), h("td", { class: "num" }, fmtMoney(e.amount)), h("td", null, e.by), h("td", null, admin && h("button", { class: "dk-btn danger sm", onClick: async () => { if (await confirmBox("حذف هذا المصروف؟", { danger: true, okText: "حذف" })) { await api("DELETE", `/api/finance/expenses/${e.id}`); render(); } } }, "حذف"))))) : empty("لا مصروفات في هذا الشهر"));
  }
  /* الخزنة */
  async function cash(box) {
    const list = await api("GET", "/api/finance/cash?month=" + month);
    async function add() {
      const k = h("select", null, Object.entries(KINDS).map(([v, l]) => h("option", { value: v }, l))), t = h("input", { placeholder: "البيان" }), a = amountIn(), n = h("input"), who = await techSelect(), whoField = field("الموظف (للسلفة)", who);
      whoField.hidden = true; k.addEventListener("change", () => whoField.hidden = k.value !== "advance");
      form("حركة خزنة", [field("النوع", k), field("البيان *", t), field("المبلغ *", a), whoField, field("ملاحظات", n)], () => api("POST", "/api/finance/cash", { kind: k.value, title: t.value, amount: a.value, notes: n.value, relatedUserId: who.value || undefined }));
    }
    box.replaceChildren(write && h("div", { class: "dk-toolbar" }, h("button", { class: "dk-btn gold", onClick: add }, icon("plus", 16), "حركة جديدة")),
      list.length ? dataTable(["التاريخ", "النوع", "البيان", "المبلغ", "بواسطة", ""], list.map(c => h("tr", null, h("td", null, fmtDateTime(c.createdAt)), h("td", null, h("span", { class: `dk-pill ${c.kind === "income" ? "green" : "red"}` }, KINDS[c.kind])), h("td", null, h("b", null, c.title), h("small", null, c.related ? `الموظف: ${c.related}` : c.notes || "")), h("td", { class: "num" }, fmtMoney(c.amount)), h("td", null, c.by), h("td", null, admin && h("button", { class: "dk-btn danger sm", onClick: async () => { if (await confirmBox("حذف هذه الحركة؟", { danger: true, okText: "حذف" })) { await api("DELETE", `/api/finance/cash/${c.id}`); render(); } } }, "حذف"))))) : empty("لا حركات خزنة في هذا الشهر"));
  }
  /* السلف */
  async function advances(box) {
    const list = await api("GET", "/api/finance/advances"), ST = { pending: ["بانتظار القرار", "gold"], approved: ["معتمدة", "green"], rejected: ["مرفوضة", "red"] };
    const review = (a, decision) => { const n = h("input", { placeholder: "ملاحظة (اختياري)" }); form(decision === "approve" ? "اعتماد السلفة" : "رفض السلفة", [field("ملاحظة", n, { wide: true })], () => api("POST", `/api/finance/advances/${a.id}/review`, { decision, notes: n.value }), decision === "approve" ? "اعتماد" : "رفض"); };
    box.replaceChildren(list.length ? dataTable(["التاريخ", "الموظف", "المبلغ", "السبب", "الحالة", ""], list.map(a => h("tr", null, h("td", null, fmtDateTime(a.createdAt)), h("td", null, h("b", null, a.userName)), h("td", { class: "num" }, fmtMoney(a.amount)), h("td", { class: "cell-trunc" }, a.purpose || "—"), h("td", null, h("span", { class: `dk-pill ${(ST[a.status] || [0, "gray"])[1]}` }, (ST[a.status] || [a.status])[0])), h("td", null, write && a.status === "pending" && h("div", { class: "actions" }, h("button", { class: "dk-btn gold sm", onClick: () => review(a, "approve") }, "اعتماد"), h("button", { class: "dk-btn danger sm", onClick: () => review(a, "reject") }, "رفض")))))) : empty("لا طلبات سلف"));
  }
  /* الخصومات */
  async function deductions(box) {
    const list = await api("GET", "/api/finance/deductions?month=" + month);
    async function add() { const who = await techSelect(), a = amountIn(), r = h("textarea", { placeholder: "سبب الخصم (يصل للموظف في إشعار)" }); form("خصم جديد", [field("الموظف *", who), field("المبلغ *", a), field("السبب *", r, { wide: true })], () => api("POST", "/api/finance/deductions", { technicianId: Number(who.value), amount: a.value, reason: r.value })); }
    box.replaceChildren(write && h("div", { class: "dk-toolbar" }, h("button", { class: "dk-btn gold", onClick: add }, icon("plus", 16), "خصم جديد")),
      list.length ? dataTable(["التاريخ", "الموظف", "المبلغ", "السبب", ""], list.map(d => h("tr", null, h("td", null, fmtDateTime(d.createdAt)), h("td", null, h("b", null, d.technicianName)), h("td", { class: "num" }, fmtMoney(d.amount)), h("td", { class: "cell-trunc" }, d.reason), h("td", null, write && h("button", { class: "dk-btn danger sm", onClick: async () => { if (await confirmBox("حذف هذا الخصم؟", { danger: true, okText: "حذف" })) { await api("DELETE", `/api/finance/deductions/${d.id}`); render(); } } }, "حذف"))))) : empty("لا خصومات في هذا الشهر"));
  }
  /* الأسعار (المدير فقط للتعديل) */
  async function pricing(box) {
    const p = await api("GET", "/api/finance/pricing"), inputs = {};
    const sections = ["company", "technician"].map(side => h("section", { class: "dk-panel" }, h("div", { class: "dk-panel-head" }, h("h3", null, SIDE[side])), h("div", { class: "dk-panel-body" }, ["appliance", "ac"].map(g => h("div", { class: "sect" }, h("h3", null, GROUP[g]), h("div", { class: "form-grid" }, ["installation", "maintenance", "needs_parts"].map(a => { const k = `${side}.${g}.${a}`; inputs[k] = amountIn(p.prices[k] ?? 0); inputs[k].disabled = !admin; return field(PRICE_LABEL[a], inputs[k]); })))))));
    box.replaceChildren(h("p", { class: "muted" }, "يُسجَّل السعر على كل زيارة وقت إغلاقها، فتغيير الأسعار لا يمس الزيارات السابقة."), h("div", { class: "dk-cols" }, sections), admin && h("div", { class: "actions", style: "margin-top:12px" }, h("button", { class: "dk-btn gold", onClick: async () => { try { await api("PUT", "/api/finance/pricing", { prices: Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, Number(el.value) || 0])) }); toast("تم حفظ الأسعار"); } catch (x) { toast(x.message, "err"); } } }, "حفظ الأسعار")));
  }
  /* سجل المراجعة */
  async function audit(box) {
    const list = await api("GET", "/api/finance/audit?month=" + month);
    box.replaceChildren(list.length ? dataTable(["الوقت", "الإجراء", "التفاصيل", "المبلغ", "المنفّذ"], list.map(r => h("tr", null, h("td", null, fmtDateTime(r.createdAt)), h("td", null, h("span", { class: "dk-pill gray" }, r.action)), h("td", { class: "cell-trunc" }, r.details || r.entity), h("td", { class: "num" }, r.amount != null ? fmtMoney(r.amount) : "—"), h("td", null, r.actor || "—")))) : empty("لا سجلات في هذا الشهر"));
  }

  const defs = [{ id: "sum", label: "الملخص", render: summary }, { id: "pay", label: "المرتبات", render: payroll }, { id: "exp", label: "المصروفات", render: expenses }, { id: "cash", label: "الخزنة", render: cash }, { id: "adv", label: "السلف", render: advances }, { id: "ded", label: "الخصومات", render: deductions }, { id: "price", label: "الأسعار", render: pricing }, { id: "plist", label: "أسعار الأعطال والقطع", render: b => priceListTab(b, hasPerm(user, "finance_manage")) }];
  if (admin) defs.push({ id: "audit", label: "سجل المراجعة", render: audit });
  let current = "sum";
  const wrapped = defs.map(d => ({ ...d, render: b => { current = d.id; return d.render(b); } }));
  function render() { body.replaceChildren(tabs(wrapped, current)); }
  root.replaceChildren(h("div", { class: "dk-page" }, pageHead("المالية", "الحسابات والمرتبات", "الإيرادات والمصروفات والمرتبات والسلف في مكان واحد.", h("label", { class: "inline" }, "الشهر", monthSel)), h("section", { class: "dk-panel" }, h("div", { class: "dk-panel-body" }, body))));
  render();
}
