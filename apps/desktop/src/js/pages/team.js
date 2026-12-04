import { h, icon, api, toast, modal, field, fmtDateTime, fmtMoney, skeleton } from "../dk.js";
import { avatar } from "./profile.js";

const NO_PERMS = ["admin", "technician"];
const ROLE_OPTS = [["technician", "فني"], ["supervisor", "مشرف"], ["follower", "متابعة"], ["accountant", "محاسب"], ["warehouse", "مخازن"], ["partner", "شريك"], ["admin", "مدير النظام"]];

export async function team(root, me) {
  const admin = me.role === "admin", salaryOnly = !admin, box = h("div");
  async function load() {
    box.replaceChildren(skeleton());
    const list = await api("GET", salaryOnly ? "/api/accounts/salaries" : "/api/accounts");
    const headers = salaryOnly ? ["الموظف", "الدور", "الراتب الأساسي", "الحالة"] : ["المستخدم", "الدور", "الراتب الأساسي", "الهاتف", "آخر ظهور", "الحالة"];
    box.replaceChildren(h("div", { class: "table-wrap" }, h("table", { class: "tbl" },
      h("thead", null, h("tr", null, headers.map(t => h("th", null, t)))),
      h("tbody", null, list.map(a => h("tr", { tabindex: 0, onClick: () => salaryOnly ? editSalary(a) : edit(a) },
        h("td", null, h("div", { class: "team-identity" }, avatar(a, "avatar team-avatar"), h("div", null, h("b", null, a.displayName), !salaryOnly && h("small", null, `@${a.username}`)))),
        h("td", null, a.roleLabel),
        h("td", { class: "num" }, fmtMoney(a.baseSalary)),
        !salaryOnly && h("td", { class: "num" }, a.phone || "—"),
        !salaryOnly && h("td", null, a.lastSeenAt ? fmtDateTime(a.lastSeenAt) : "لم يدخل بعد"),
        h("td", null, h("span", { class: `dk-pill ${a.disabled ? "red" : "green"}` }, a.disabled ? "معطّل" : "نشط"))))))));
  }

  function editSalary(a) {
    const salary = h("input", { type: "number", min: "0", max: "9999999999.99", step: "0.01", required: true, value: a.baseSalary ?? 0 });
    const err = h("div", { class: "form-error", hidden: true });
    let m;
    const save = h("button", { class: "dk-btn gold", onClick: async () => {
      err.hidden = true; save.disabled = true;
      try {
        await api("PATCH", `/api/accounts/${a.id}/salary`, { baseSalary: salary.value });
        toast("تم تحديث الراتب الأساسي"); m.close(); load();
      } catch (e) { err.textContent = e.message; err.hidden = false; save.disabled = false; }
    } }, "حفظ الراتب");
    m = modal({ title: "تعديل الراتب الأساسي", subtitle: `${a.displayName} · ${a.roleLabel}`, body: h("div", { class: "form-grid" }, err, field("الراتب الأساسي الشهري", salary, { wide: true }), h("small", { class: "muted wide" }, "هذه الصلاحية تتيح تعديل الراتب الأساسي فقط.")), footer: [h("button", { class: "dk-btn ghost", onClick: () => m.close() }, "إلغاء"), save] });
  }

  function edit(a) {
    const isNew = !a, f = {
      displayName: h("input", { value: a?.displayName || "" }),
      username: h("input", { value: a?.username || "", disabled: !isNew, autocomplete: "off", dir: "ltr" }),
      phone: h("input", { value: a?.phone || "", type: "tel" }),
      role: h("select", null, ROLE_OPTS.map(([v, l]) => h("option", { value: v, selected: v === (a?.role || "technician") }, l))),
      baseSalary: h("input", { type: "number", min: "0", max: "9999999999.99", step: "0.01", required: true, value: a?.baseSalary ?? 0 }),
      password: h("input", { type: "text", autocomplete: "off", dir: "ltr", placeholder: isNew ? "كلمة مرور مؤقتة (12+ حرفًا)" : "اتركها فارغة إن لم تُرد التغيير" })
    };
    const permBox = h("div", { class: "perm-grid" }), permWrap = h("div", { class: "field wide" }, h("span", { class: "field-label" }, "الصلاحيات"), h("small", { class: "muted", style: "display:block;margin-bottom:8px" }, "الافتراضي حسب الدور. فعّل أو ألغِ أي صلاحية لهذا المستخدم تحديدًا."), permBox);
    let defs = null, checks = {};
    const drawPerms = keys => { permBox.replaceChildren(...defs.perms.map(p => { const c = h("input", { type: "checkbox", checked: keys.includes(p.key) }); checks[p.key] = c; return h("label", { class: "check perm" }, c, p.label); })); };
    const showPerms = () => { permWrap.hidden = NO_PERMS.includes(f.role.value); };
    api("GET", "/api/permissions").then(d => { defs = d; drawPerms(isNew || (a && a.role !== f.role.value) ? d.roleDefaults[f.role.value] || [] : (a?.permissions || [])); showPerms(); }).catch(() => {});
    f.role.addEventListener("change", () => { showPerms(); if (defs) drawPerms(defs.roleDefaults[f.role.value] || []); });
    const wanted = () => defs && !NO_PERMS.includes(f.role.value) ? Object.keys(checks).filter(k => checks[k].checked) : undefined;
    const disabled = h("input", { type: "checkbox", checked: !!a?.disabled }), err = h("div", { class: "form-error", hidden: true });
    const save = h("button", { class: "dk-btn gold", onClick: async () => {
      err.hidden = true; save.disabled = true;
      try {
        const baseSalary = f.baseSalary.value;
        if (isNew) await api("POST", "/api/accounts", { displayName: f.displayName.value, username: f.username.value, phone: f.phone.value, role: f.role.value, baseSalary, password: f.password.value, permissions: wanted() });
        else await api("PATCH", `/api/accounts/${a.id}`, { displayName: f.displayName.value, phone: f.phone.value, role: f.role.value, baseSalary, permissions: wanted(), disabled: disabled.checked, ...(f.password.value ? { password: f.password.value } : {}) });
        toast("تم الحفظ"); m.close(); load();
      } catch (e) { err.textContent = e.message; err.hidden = false; save.disabled = false; }
    } }, "حفظ");
    const m = modal({ title: isNew ? "مستخدم جديد" : "تعديل المستخدم", subtitle: isNew ? "سيُطلب منه تغيير كلمة المرور عند أول دخول" : `@${a.username}`, body: h("div", { class: "form-grid" }, err, field("الاسم", f.displayName), field("اسم المستخدم", f.username, { hint: "حروف إنجليزية وأرقام" }), field("الدور", f.role), field("الهاتف", f.phone), field("الراتب الأساسي الشهري", f.baseSalary), permWrap, field(isNew ? "كلمة المرور المؤقتة" : "كلمة مرور جديدة (إعادة ضبط)", f.password, { wide: true }), !isNew && a.id !== me.id && h("label", { class: "check field wide" }, disabled, "تعطيل الحساب ومنع الدخول")), footer: [h("button", { class: "dk-btn ghost", onClick: () => m.close() }, "إلغاء"), save] });
  }

  root.replaceChildren(h("div", { class: "dk-page" }, h("div", { class: "page-head" }, h("div", null, h("span", { class: "eyebrow" }, "الإدارة"), h("h2", null, "المستخدمون والصلاحيات"), h("p", null, "كل دور يرى فقط ما يخصه.")), h("div", { class: "actions" }, h("button", { class: "dk-btn gold", onClick: () => edit(null) }, icon("plus"), "مستخدم جديد"))), h("section", { class: "dk-panel" }, box)));
  if (salaryOnly) {
    root.querySelector(".page-head h2").textContent = "الرواتب الأساسية";
    root.querySelector(".page-head p").textContent = "يمكنك تعديل الراتب الأساسي للموظفين فقط.";
    root.querySelector(".page-head .actions")?.remove();
  }
  load();
}
