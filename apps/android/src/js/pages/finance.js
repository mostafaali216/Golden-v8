/* المالية — بطاقات محفظة + قوائم الحركات + كشف المرتبات */
import { priceListTab } from "../pricelist.js";
import { hasPerm, fmtDateTime, monthField, thisMonth, toCsvDownload } from "../ui.js";
import { h, gi, api, toast, confirmSheet, formSheet, btn, pill, field, numIn, empty, skel, chips, row, group, stagger, countUp, fab, kv, page, mfmt, shortTime } from "../gk.js";

const KINDS = { income: "إيراد", expense: "مصروف", withdrawal: "سحب", advance: "سلفة" };
const ROLE = { technician: "فني", follower: "متابع", accountant: "محاسب", warehouse: "مخزن", supervisor: "مشرف", partner: "شريك" };
const PL = { installation: "تركيب", maintenance: "صيانة", needs_parts: "زيارة قطع غيار" }, GR = { appliance: "أجهزة منزلية", ac: "تكييف" }, SIDE = { company: "سعر الشركة (إيراد)", technician: "أجر الفني" };
const ST = { pending: ["بانتظار القرار", "gold"], approved: ["معتمدة", "green"], rejected: ["مرفوضة", "red"] };
const TABS = [["sum", "الملخص"], ["pay", "المرتبات"], ["exp", "المصروفات"], ["cash", "الخزنة"], ["adv", "السلف"], ["ded", "الخصومات"], ["price", "الأسعار"], ["plist", "أسعار الأعطال"]];

export async function finance(root, user) {
  const write = hasPerm(user, "finance_manage"), admin = user.role === "admin"; if (admin) TABS.push(["audit", "المراجعة"]);
  let month = thisMonth(), tab = "sum"; const body = h("div", { class: "gk-fin" });
  const monthSel = monthField(month, v => { month = v; go(tab); }); monthSel.classList?.add("gk-month");
  const techSelect = async () => { const s = h("select", null, h("option", { value: "" }, "اختر الموظف…")); (await api("GET", "/api/accounts")).filter(a => a.role !== "admin" && !a.disabled).forEach(a => s.append(h("option", { value: a.id }, `${a.displayName} (${ROLE[a.role] || a.role})`))); return s; };
  const refresh = () => go(tab);
  const del = (msg, url) => async () => { if (await confirmSheet(msg, { okText: "حذف", danger: true })) { try { await api("DELETE", url); refresh(); } catch (e) { toast(e.message, "err"); } } };
  const mvRow = (title, sub, amt, tone, onDel) => row({ title, sub, trail: h("div", { class: "gk-amt" }, h("b", { class: tone }, `${tone === "neg" ? "−" : "+"}${mfmt(amt)}`), onDel && h("button", { class: "gk-icon sm", type: "button", "aria-label": "حذف", onClick: e => { e.stopPropagation(); onDel(); } }, gi("trash", 16))) });

  const T = {
    async sum() {
      const s = await api("GET", "/api/finance/summary?month=" + month), n = h("strong", null, "0"); setTimeout(() => countUp(n, s.cashBalance), 100);
      body.replaceChildren(h("div", { class: "gk-wallet" }, h("small", null, "رصيد الخزنة الحالي"), h("div", { class: "gk-wallet-n" }, n, h("span", null, "جنيه")), h("div", { class: "gk-wallet-sub" }, h("div", null, h("small", null, "صافي الشهر"), h("b", { class: s.net >= 0 ? "pos" : "neg" }, mfmt(s.net))), h("div", null, h("small", null, "الإيرادات"), h("b", null, mfmt(s.income))), h("div", null, h("small", null, "المصروفات"), h("b", null, mfmt(s.expenses))))),
        h("div", { class: "gk-car mini" }, [["تكلفة المرتبات", s.payrollCost, "violet", "team"], ["مسحوبات", s.withdrawals, "red", "cash"], ["سلف معتمدة", s.advances, "gold", "finance"]].map(([l, v, t, i]) => h("div", { class: `gk-kpi sm ${t}` }, h("span", { class: "gk-kpi-ico" }, gi(i, 22)), h("strong", null, mfmt(v)), h("small", null, l)))),
        group("تفصيل الإيراد", ...[["مستحقات الشركة من الزيارات", s.companyRevenue], ["مبالغ حصّلها الفنيون من العملاء", s.customerCharges], ["إيرادات نقدية أخرى", s.cashIncome]].map(([l, v]) => row({ title: l, trail: h("b", null, `${mfmt(v)} ج`) }))));
    },
    async pay() {
      const { rows } = await api("GET", "/api/finance/payroll?month=" + month);
      body.replaceChildren(h("div", { class: "gk-acts" }, btn("تصدير CSV", "sm", () => toCsvDownload(`payroll-${month}.csv`, [["الاسم", "الدور", "الأساسي", "زيارات منجزة", "زيارات قطع", "مكررة", "المستحق", "خصم تكرار", "خصومات", "سلف", "الصافي"], ...rows.map(r => [r.name, ROLE[r.role] || r.role, r.baseSalary, r.completed, r.needsParts, r.repeats, r.earned, r.repeatDeduction, r.deductions, r.advances, r.net])]), "download")),
        ...(rows.length ? rows.map(r => h("article", { class: "gk-slip" }, h("header", null, h("div", null, h("b", null, r.name), h("small", null, ROLE[r.role] || r.role)), h("div", { class: "gk-slip-net" }, h("small", null, "الصافي"), h("b", null, mfmt(r.net)))),
          h("div", { class: "gk-kvs" }, kv("الأساسي", mfmt(r.baseSalary)), kv("منجزة", r.completed), kv("قطع", r.needsParts), kv("مكررة", r.repeats || "—"), kv("مستحق الزيارات", mfmt(r.earned)), kv("خصم التكرار", r.repeatDeduction ? `−${mfmt(r.repeatDeduction)}` : "—"), kv("خصومات", r.deductions ? `−${mfmt(r.deductions)}` : "—"), kv("سلف", r.advances ? `−${mfmt(r.advances)}` : "—")))) : [empty("لا يوجد موظفون", "", "team")]));
    },
    async exp() {
      const list = await api("GET", "/api/finance/expenses?month=" + month);
      const add = () => { const t = h("input", { placeholder: "مثال: إيجار، كهرباء" }), a = numIn(), c = h("input", { placeholder: "تصنيف" }), n = h("input"); formSheet({ title: "مصروف جديد", fields: [field("البند *", t), field("المبلغ *", a), field("التصنيف", c), field("ملاحظات", n)], submit: () => api("POST", "/api/finance/expenses", { title: t.value, amount: a.value, category: c.value, notes: n.value }), done: refresh }); };
      body.replaceChildren(list.length ? group(null, ...list.map(e => mvRow(e.title, `${e.category || ""} · ${e.by} · ${shortTime(e.createdAt)}${e.notes ? " · " + e.notes : ""}`, e.amount, "neg", admin && del("حذف هذا المصروف؟", `/api/finance/expenses/${e.id}`)))) : empty("لا مصروفات في هذا الشهر", "", "finance"), write && fab("مصروف", "plus", add));
    },
    async cash() {
      const list = await api("GET", "/api/finance/cash?month=" + month);
      const add = async () => { const k = h("select", null, Object.entries(KINDS).map(([v, l]) => h("option", { value: v }, l))), t = h("input", { placeholder: "البيان" }), a = numIn(), n = h("input"), who = await techSelect(), wf = field("الموظف (للسلفة)", who); wf.hidden = true; k.addEventListener("change", () => wf.hidden = k.value !== "advance");
        formSheet({ title: "حركة خزنة", fields: [field("النوع", k), field("البيان *", t), field("المبلغ *", a), wf, field("ملاحظات", n)], submit: () => api("POST", "/api/finance/cash", { kind: k.value, title: t.value, amount: a.value, notes: n.value, relatedUserId: who.value || undefined }), done: refresh }); };
      body.replaceChildren(list.length ? group(null, ...list.map(c => mvRow(c.title, `${KINDS[c.kind]} · ${c.related ? "الموظف: " + c.related + " · " : ""}${c.by} · ${shortTime(c.createdAt)}`, c.amount, c.kind === "income" ? "pos" : "neg", admin && del("حذف هذه الحركة؟", `/api/finance/cash/${c.id}`)))) : empty("لا حركات خزنة في هذا الشهر", "", "cash"), write && fab("حركة", "plus", add));
    },
    async adv() {
      const list = await api("GET", "/api/finance/advances");
      const review = (a, d) => { const n = h("input", { placeholder: "ملاحظة (اختياري)" }); formSheet({ title: d === "approve" ? "اعتماد السلفة" : "رفض السلفة", subtitle: `${a.userName} · ${mfmt(a.amount)} جنيه`, okText: d === "approve" ? "اعتماد" : "رفض", danger: d !== "approve", fields: field("ملاحظة", n), submit: () => api("POST", `/api/finance/advances/${a.id}/review`, { decision: d, notes: n.value }), done: refresh }); };
      body.replaceChildren(...(list.length ? list.map(a => h("article", { class: "gk-adv" }, h("header", null, h("div", null, h("b", null, a.userName), h("small", null, `${a.purpose || "—"} · ${shortTime(a.createdAt)}`)), h("div", { class: "gk-adv-amt" }, h("b", null, mfmt(a.amount)), pill(...(ST[a.status] || [a.status, "gray"])))), write && a.status === "pending" && h("div", { class: "gk-decide two" }, btn("رفض", "danger", () => review(a, "reject"), "x"), btn("اعتماد", "gold", () => review(a, "approve"), "check")))) : [empty("لا طلبات سلف", "", "finance")])); stagger(body);
    },
    async ded() {
      const list = await api("GET", "/api/finance/deductions?month=" + month);
      const add = async () => { const who = await techSelect(), a = numIn(), r = h("textarea", { placeholder: "سبب الخصم (يصل للموظف في إشعار)" }); formSheet({ title: "خصم جديد", fields: [field("الموظف *", who), field("المبلغ *", a), field("السبب *", r)], submit: () => api("POST", "/api/finance/deductions", { technicianId: Number(who.value), amount: a.value, reason: r.value }), done: refresh }); };
      body.replaceChildren(list.length ? group(null, ...list.map(d => mvRow(d.technicianName, `${d.reason} · ${shortTime(d.createdAt)}`, d.amount, "neg", write && del("حذف هذا الخصم؟", `/api/finance/deductions/${d.id}`)))) : empty("لا خصومات في هذا الشهر", "", "finance"), write && fab("خصم", "plus", add));
    },
    async plist() { await priceListTab(body, write); },
    async price() {
      const p = await api("GET", "/api/finance/pricing"), inp = {};
      body.replaceChildren(h("p", { class: "gk-hint" }, "يُسجَّل السعر على كل زيارة وقت إغلاقها، فتغيير الأسعار لا يمس الزيارات السابقة."),
        ...["company", "technician"].map(side => h("section", { class: "gk-group" }, h("h4", null, SIDE[side]), h("div", { class: "gk-form pad" }, ["appliance", "ac"].flatMap(g => ["installation", "maintenance", "needs_parts"].map(a => { const k = `${side}.${g}.${a}`; inp[k] = numIn(p.prices[k] ?? 0); inp[k].disabled = !admin; return field(`${GR[g]} · ${PL[a]}`, inp[k]); }))))),
        admin && btn("حفظ الأسعار", "gold block", async () => { try { await api("PUT", "/api/finance/pricing", { prices: Object.fromEntries(Object.entries(inp).map(([k, el]) => [k, Number(el.value) || 0])) }); toast("تم حفظ الأسعار"); } catch (x) { toast(x.message, "err"); } }, "check"));
    },
    async audit() {
      const list = await api("GET", "/api/finance/audit?month=" + month);
      body.replaceChildren(list.length ? group(null, ...list.map(r => row({ title: r.action, sub: `${r.details || r.entity || ""} · ${r.actor || "—"} · ${shortTime(r.createdAt)}`, trail: r.amount != null ? h("b", null, mfmt(r.amount)) : null }))) : empty("لا سجلات في هذا الشهر", "", "finance"));
    },
  };
  async function go(v) { tab = v; body.replaceChildren(skel(4)); try { await T[v](); stagger(body); } catch (e) { body.replaceChildren(h("div", { class: "gk-err" }, e.message)); } }
  root.replaceChildren(page(h("div", { class: "gk-sticky" }, h("label", { class: "gk-monthrow" }, gi("clock", 18), h("span", null, "الشهر"), monthSel), chips(TABS, tab, go)), body)); await go(tab);
}
