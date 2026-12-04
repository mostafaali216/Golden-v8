/* الفريق — قائمة أشخاص + ورقة تحرير بصلاحيات كمفاتيح تبديل */
import { fmtDateTime } from "../ui.js";
import { avatar } from "./profile.js";
import { h, gi, api, toast, openSheet, formSheet, btn, pill, field, numIn, toggle, empty, skel, row, group, searchBox, stagger, fab, page, mfmt, shortTime } from "../gk.js";

const NO_PERMS = ["admin", "technician"];
const ROLE_OPTS = [["technician", "فني"], ["supervisor", "مشرف"], ["follower", "متابعة"], ["accountant", "محاسب"], ["warehouse", "مخازن"], ["partner", "شريك"], ["admin", "مدير النظام"]];
export async function team(root, me) {
  const admin = me.role === "admin", salaryOnly = !admin; let all = [], q = ""; const box = h("div", { class: "gk-group-body" });
  const draw = () => { const t = q.toLowerCase(), rows = all.filter(a => !t || a.displayName.toLowerCase().includes(t) || (a.username || "").toLowerCase().includes(t));
    box.replaceChildren(...(rows.length ? rows.map(a => row({ title: a.displayName, sub: `${a.roleLabel} · ${mfmt(a.baseSalary)} جنيه${!salaryOnly ? " · " + (a.lastSeenAt ? shortTime(a.lastSeenAt) : "لم يدخل بعد") : ""}`, lead: avatar(a, "gk-av"), trail: pill(a.disabled ? "معطّل" : "نشط", a.disabled ? "red" : "green"), onClick: () => salaryOnly ? editSalary(a) : edit(a) })) : [empty("لا نتائج", "", "team")])); stagger(box); };
  async function load() { box.replaceChildren(skel(5)); all = await api("GET", salaryOnly ? "/api/accounts/salaries" : "/api/accounts"); draw(); }
  function editSalary(a) { const s = numIn(a.baseSalary ?? 0, { max: "9999999999.99", step: "0.01" }); formSheet({ title: "تعديل الراتب الأساسي", subtitle: `${a.displayName} · ${a.roleLabel}`, okText: "حفظ الراتب", fields: [field("الراتب الأساسي الشهري", s, "هذه الصلاحية تتيح تعديل الراتب الأساسي فقط."), ], submit: () => api("PATCH", `/api/accounts/${a.id}/salary`, { baseSalary: s.value }), done: () => { toast("تم تحديث الراتب الأساسي"); load(); } }); }
  function edit(a) {
    const isNew = !a, f = { displayName: h("input", { value: a?.displayName || "" }), username: h("input", { value: a?.username || "", disabled: !isNew, autocomplete: "off", dir: "ltr" }), phone: h("input", { value: a?.phone || "", type: "tel" }), role: h("select", null, ROLE_OPTS.map(([v, l]) => h("option", { value: v, selected: v === (a?.role || "technician") }, l))), baseSalary: numIn(a?.baseSalary ?? 0, { max: "9999999999.99", step: "0.01" }), password: h("input", { type: "text", autocomplete: "off", dir: "ltr", placeholder: isNew ? "كلمة مرور مؤقتة (12+ حرفًا)" : "اتركها فارغة إن لم تُرد التغيير" }) };
    const permBox = h("div", { class: "gk-perms" }), permWrap = h("div", null, h("h5", { class: "gk-h" }, "الصلاحيات"), h("small", { class: "gk-hint" }, "الافتراضي حسب الدور. فعّل أو ألغِ أي صلاحية لهذا المستخدم تحديدًا."), permBox);
    let defs = null; const checks = {}, dis = h("input", { type: "checkbox", checked: !!a?.disabled });
    const drawPerms = keys => permBox.replaceChildren(...defs.perms.map(p => { const sw = toggle(keys.includes(p.key)); checks[p.key] = sw.querySelector("input"); return h("div", { class: "gk-perm" }, h("span", null, p.label), sw); }));
    const showPerms = () => { permWrap.hidden = NO_PERMS.includes(f.role.value); };
    api("GET", "/api/permissions").then(d => { defs = d; drawPerms(isNew || (a && a.role !== f.role.value) ? d.roleDefaults[f.role.value] || [] : (a?.permissions || [])); showPerms(); }).catch(() => {});
    f.role.addEventListener("change", () => { showPerms(); if (defs) drawPerms(defs.roleDefaults[f.role.value] || []); });
    const wanted = () => defs && !NO_PERMS.includes(f.role.value) ? Object.keys(checks).filter(k => checks[k].checked) : undefined;
    formSheet({ title: isNew ? "مستخدم جديد" : "تعديل المستخدم", subtitle: isNew ? "سيُطلب منه تغيير كلمة المرور عند أول دخول" : `@${a.username}`,
      fields: [field("الاسم", f.displayName), field("اسم المستخدم", f.username, "حروف إنجليزية وأرقام"), field("الدور", f.role), field("الهاتف", f.phone), field("الراتب الأساسي الشهري", f.baseSalary), permWrap, field(isNew ? "كلمة المرور المؤقتة" : "كلمة مرور جديدة (إعادة ضبط)", f.password), !isNew && a.id !== me.id && h("label", { class: "gk-line" }, dis, "تعطيل الحساب ومنع الدخول")],
      submit: () => { const baseSalary = f.baseSalary.value; return isNew ? api("POST", "/api/accounts", { displayName: f.displayName.value, username: f.username.value, phone: f.phone.value, role: f.role.value, baseSalary, password: f.password.value, permissions: wanted() }) : api("PATCH", `/api/accounts/${a.id}`, { displayName: f.displayName.value, phone: f.phone.value, role: f.role.value, baseSalary, permissions: wanted(), disabled: dis.checked, ...(f.password.value ? { password: f.password.value } : {}) }); }, done: () => { toast("تم الحفظ"); load(); } });
  }
  root.replaceChildren(page(h("div", { class: "gk-sticky" }, searchBox(salaryOnly ? "بحث في الموظفين" : "بحث بالاسم أو اسم المستخدم", v => { q = v; draw(); })), salaryOnly && h("p", { class: "gk-hint" }, "يمكنك تعديل الراتب الأساسي للموظفين فقط."), h("section", { class: "gk-group" }, box), !salaryOnly && fab("مستخدم جديد", "plus", () => edit(null))));
  await load();
}
