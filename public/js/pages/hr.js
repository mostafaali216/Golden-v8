import { h, api, modal, toast, field, empty, pageHead, tabs, fmtNum, fmtMoney, confirmBox } from "../ui.js";

const TYPES = { sick: "مرضي", regular: "اعتيادي", casual: "عارضة", mission: "مأمورية خارجية" };
const ST = { pending: ["بانتظار الاعتماد", "gold"], approved: ["معتمد", "green"], rejected: ["مرفوض", "red"], cancelled: ["ملغي", "gray"] };
const today = () => new Date().toISOString().slice(0, 10);
const badge = s => h("span", { class: `badge ${ST[s][1]}` }, ST[s][0]);
const row = (r, actions) => h("div", { class: "leave-row" }, h("div", { class: "leave-main" }, r.name && h("b", null, r.name), h("span", null, `${r.typeLabel} — ${fmtNum(r.days)} يوم`), h("small", { class: "muted" }, `${r.from}${r.to !== r.from ? ` ← ${r.to}` : ""}${r.reason ? ` • ${r.reason}` : ""}`), r.deduction > 0 && h("small", { class: "muted" }, `خصم ${fmtMoney(r.deduction)} ج`), r.decisionNote && h("small", { class: "muted" }, `ملاحظة: ${r.decisionNote}`)), badge(r.status), actions);

/** إجازاتي: الرصيد + تقديم طلب (للفني وللموظفين) */
export async function myLeaves(box) {
  const d = await api("GET", "/api/me/leaves"), pol = await api("GET", "/api/leaves/policy").catch(() => ({ sickDeductionPct: 0 }));
  const bal = (l, v) => h("div", { class: "leave-bal" }, h("small", null, l), h("b", null, fmtNum(v)), h("em", null, "يوم"));
  const reload = () => myLeaves(box);
  function create(kind) {
    const type = h("select", null, Object.entries(TYPES).filter(([k]) => kind === "mission" ? k === "mission" : k !== "mission").map(([k, v]) => h("option", { value: k }, v))), from = h("input", { type: "date", value: today(), min: today() }), to = h("input", { type: "date", value: today(), min: today() }), why = h("textarea", { rows: 3, placeholder: kind === "mission" ? "وجهة المأمورية وسببها" : "السبب (اختياري)" }), err = h("p", { class: "form-error" });
    from.addEventListener("change", () => { to.min = from.value; if (to.value < from.value) to.value = from.value; });
    const sickNote = h("small", { class: "muted" }, pol.sickDeductionPct > 0 ? `الإجازة المرضية يُخصم عنها ${pol.sickDeductionPct}% من اليوم (للموظفين بمرتب ثابت).` : "");
    const m = modal({ title: kind === "mission" ? "طلب مأمورية خارجية" : "طلب إجازة", body: h("div", null, err, h("div", { class: "form-grid" }, kind === "mission" ? null : field("النوع", type), field("من", from), field("إلى", to), field("السبب", why, { wide: true })), sickNote), footer: [h("button", { class: "btn gold", type: "button", onClick: async e => { err.textContent = ""; const b = e.currentTarget; b.disabled = true; try { await api("POST", "/api/me/leaves", { type: kind === "mission" ? "mission" : type.value, from: from.value, to: to.value, reason: why.value.trim() }); m.close(); toast("تم إرسال الطلب للاعتماد"); reload(); } catch (ex) { err.textContent = ex.message; } b.disabled = false; } }, "إرسال الطلب")] });
  }
  box.replaceChildren(
    h("div", { class: "leave-bals" }, bal("مرضي", d.balances.sick), bal("اعتيادي", d.balances.regular), bal("عارضة", d.balances.casual)),
    h("div", { class: "toolbar" }, h("button", { class: "btn gold", type: "button", onClick: () => create("leave") }, "طلب إجازة"), h("button", { class: "btn", type: "button", onClick: () => create("mission") }, "طلب مأمورية خارجية")),
    h("p", { class: "muted" }, "كل الطلبات تحتاج اعتمادًا قبل التنفيذ. الأرصدة يحددها المدير."),
    d.requests.length ? h("div", { class: "leave-list" }, d.requests.map(r => row(r, r.status === "pending" && h("button", { class: "btn small", type: "button", onClick: async () => { await api("POST", `/api/me/leaves/${r.id}/cancel`); reload(); } }, "إلغاء")))) : empty("لا توجد طلبات", "اضغط «طلب إجازة» لتقديم أول طلب"));
}
export async function myLeavesPage(root) { root.replaceChildren(pageHead("الموارد", "إجازاتي ومأمورياتي", "رصيدك وطلباتك")); const box = h("div"); root.append(box); await myLeaves(box); }

/** صفحة الاعتماد والأرصدة (المدير/المشرف/المحاسب أو من لديه الصلاحية) */
export async function leavesPage(root, user) {
  const isAdmin = user.role === "admin", canApprove = isAdmin || (user.permissions || []).includes("leave_approve");
  root.replaceChildren(h("div", { class: "dk-page gk-page" }, pageHead("الموارد", "الإجازات والمأموريات", canApprove ? "اعتماد الطلبات وإدارة الأرصدة" : "رصيدك وطلباتك"), tabs([
    ...(canApprove ? [{ id: "req", label: "الطلبات", render: requests }] : []), { id: "mine", label: "طلباتي", render: myLeaves },
    ...(isAdmin ? [{ id: "bal", label: "الأرصدة والسياسة", render: balances }] : [])])));
  async function requests(box) {
    const { requests } = await api("GET", "/api/leaves"), pend = requests.filter(r => r.status === "pending"), rest = requests.filter(r => r.status !== "pending");
    const decide = (r, approve) => () => {
      const days = h("input", { type: "number", min: 1, max: r.days, value: r.days, disabled: !approve, dir: "ltr" }), note = h("input", { placeholder: approve ? "ملاحظة (اختياري)" : "سبب الرفض (اختياري)" });
      const after = h("small", { class: "muted" }); const upd = () => { after.textContent = r.balance == null ? "" : `الرصيد بعد الاعتماد: ${fmtNum(r.balance - Number(days.value || 0))} يوم`; }; days.addEventListener("input", upd); upd();
      const m = modal({ title: `${approve ? "اعتماد" : "رفض"} ${r.typeLabel} — ${r.name}`, subtitle: `${r.from}${r.to !== r.from ? ` ← ${r.to}` : ""}`,
        body: h("div", null, h("div", { class: "leave-bals" }, h("div", { class: "leave-bal" }, h("small", null, "المطلوب"), h("b", null, fmtNum(r.days)), h("em", null, "يوم")), r.balance != null && h("div", { class: "leave-bal" }, h("small", null, `رصيد ${r.typeLabel}`), h("b", null, fmtNum(r.balance)), h("em", null, "يوم")), r.balances && r.type !== "mission" && h("small", { class: "muted" }, `مرضي ${r.balances.sick} · اعتيادي ${r.balances.regular} · عارضة ${r.balances.casual}`)), r.reason && h("p", { class: "muted" }, `السبب: ${r.reason}`), h("div", { class: "form-grid" }, approve && field("الأيام المعتمدة (يمكن أقل من المطلوب)", days), field("ملاحظة", note, { wide: true })), after),
        footer: h("button", { class: `btn ${approve ? "gold" : "danger"}`, type: "button", onClick: async e => { const b = e.currentTarget; b.disabled = true; try { await api("POST", `/api/leaves/${r.id}/decide`, { approve, note: note.value, ...(approve ? { days: Number(days.value) } : {}) }); toast(approve ? "تم الاعتماد" : "تم الرفض"); m.close(); window.dispatchEvent(new Event("golden:badges")); requests(box); } catch (er) { toast(er.message, "err"); b.disabled = false; } } }, approve ? "اعتماد" : "رفض") });
    };
    const act = r => h("div", { class: "leave-act" }, h("button", { class: "btn small gold", type: "button", onClick: decide(r, true) }, "اعتماد"), h("button", { class: "btn small danger", type: "button", onClick: decide(r, false) }, "رفض"));
    const leavesReload = () => requests_(box);
    box.replaceChildren(h("h3", null, `بانتظار الاعتماد (${fmtNum(pend.length)})`), pend.length ? h("div", { class: "leave-list" }, pend.map(r => h("div", null, row(r, act(r)), r.balance != null && h("small", { class: "muted" }, `رصيد ${r.typeLabel} الحالي: ${fmtNum(r.balance)} يوم`)))) : empty("لا توجد طلبات معلّقة"), h("h3", null, "السجل"), rest.length ? h("div", { class: "leave-list" }, rest.slice(0, 80).map(r => row(r))) : h("p", { class: "muted" }, "—"));
  }
  const requests_ = box => requests(box);
  async function balances(box) {
    const { people } = await api("GET", "/api/leaves/balances"), pol = await api("GET", "/api/leaves/policy");
    const pct = h("input", { type: "number", min: 0, max: 100, value: pol.sickDeductionPct, dir: "ltr" });
    box.replaceChildren(
      h("section", { class: "card" }, h("h3", null, "خصم الإجازة المرضية"), h("p", { class: "muted" }, "نسبة من أجر اليوم (المرتب ÷ 30) تُخصم تلقائيًا عند اعتماد إجازة مرضية للموظف بمرتب ثابت. اتركها 0 لعدم الخصم."), h("div", { class: "toolbar" }, field("النسبة %", pct), h("button", { class: "btn gold", type: "button", onClick: async () => { try { await api("PUT", "/api/leaves/policy", { sickDeductionPct: Number(pct.value) }); toast("تم الحفظ"); } catch (e) { toast(e.message, "err"); } } }, "حفظ"))),
      h("section", { class: "card" }, h("h3", null, "أرصدة الإجازات (بالأيام)"), h("div", { class: "table-wrap" }, h("table", { class: "tbl" }, h("thead", null, h("tr", null, ["الموظف", "مرضي", "اعتيادي", "عارضة", ""].map(x => h("th", null, x)))), h("tbody", null, people.map(p => { const ins = ["sick", "regular", "casual"].map(k => h("input", { type: "number", min: 0, max: 365, step: "0.5", value: p.balances[k], class: "leave-in", dir: "ltr" })); return h("tr", null, h("td", null, p.name), ins.map(i => h("td", null, i)), h("td", null, h("button", { class: "btn small", type: "button", onClick: async () => { try { await api("PUT", `/api/leaves/balances/${p.id}`, { sick: Number(ins[0].value), regular: Number(ins[1].value), casual: Number(ins[2].value) }); toast("تم الحفظ"); } catch (e) { toast(e.message, "err"); } } }, "حفظ"))); }))))));
  }
}

/** تحويل عهدة بين فنيين (المخزن/المدير أو من لديه الصلاحية) */
export async function custodyTransferModal(done) {
  const [list, accs] = await Promise.all([api("GET", "/api/wh/custody"), api("GET", "/api/accounts")]);
  const techs = accs.filter(a => a.role === "technician" && !a.disabled);
  const from = h("select", null, techs.map(a => h("option", { value: a.id }, a.displayName))), to = h("select", null, techs.map((a, i) => h("option", { value: a.id, selected: i === 1 }, a.displayName))), item = h("select", null), qty = h("input", { type: "number", min: 1, value: 1 }), note = h("input", { placeholder: "ملاحظة (اختياري)" }), err = h("p", { class: "form-error" }), max = h("small", { class: "muted" });
  const fill = () => { const mine = list.filter(c => String(c.technicianId) === from.value); item.replaceChildren(...(mine.length ? mine.map(c => h("option", { value: c.itemName, "data-q": c.quantity }, `${c.itemName} (${c.quantity})`)) : [h("option", { value: "" }, "لا توجد عهدة عند هذا الفني")])); upd(); };
  const upd = () => { const o = item.selectedOptions[0]; max.textContent = o?.dataset.q ? `المتاح: ${o.dataset.q}` : ""; };
  from.addEventListener("change", fill); item.addEventListener("change", upd); fill();
  const m = modal({ title: "تحويل عهدة بين فنيين", body: h("div", null, err, h("div", { class: "form-grid" }, field("من الفني", from), field("إلى الفني", to), field("الصنف", item), field("الكمية", qty, { hint: "" }), field("ملاحظة", note, { wide: true })), max),
    footer: [h("button", { class: "btn gold", type: "button", onClick: async e => { err.textContent = ""; const b = e.currentTarget; b.disabled = true; try { await api("POST", "/api/wh/custody/transfer", { fromId: Number(from.value), toId: Number(to.value), itemName: item.value, quantity: Number(qty.value), note: note.value.trim() }); m.close(); toast("تم تحويل العهدة"); done?.(); } catch (ex) { err.textContent = ex.message; } b.disabled = false; } }, "تحويل")] });
}
