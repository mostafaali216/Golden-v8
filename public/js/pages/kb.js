import { faultsManager } from "../appliance.js";
import { h, api, modal, toast, field, confirmBox, empty, pageHead, tabs, icon, openViewer, downloadApi, fmtNum } from "../ui.js";
import { applianceTypes, HOME } from "../appliance.js";

const fileUrl = f => `/api/kb/files/${f.id}`;
const fileIsMedia = f => /^(image|video)\//.test(f.mime);
const sizeTxt = n => n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`;
const readB64 = file => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });

/** عرض عنصر معرفة (للفني وللمدير) */
export function kbCard(it, { onEdit, onDelete } = {}) {
  const media = it.files.filter(fileIsMedia).map(f => ({ url: fileUrl(f), mime: f.mime, name: f.name }));
  return h("article", { class: "kb-card" },
    h("div", { class: "kb-top" }, h("b", null, it.title), h("span", { class: "grow" }), onEdit && h("button", { class: "btn small", type: "button", onClick: onEdit }, "تعديل"), onDelete && h("button", { class: "btn small danger", type: "button", onClick: onDelete }, "حذف")),
    h("div", { class: "kb-tags" }, [it.brand, it.model, it.deviceKey, it.fault, it.code && `كود ${it.code}`].filter(Boolean).map(t => h("span", { class: "badge gray" }, t))),
    it.body && h("p", { class: "kb-body" }, it.body),
    it.files.length > 0 && h("div", { class: "kb-files" }, it.files.map(f => h("button", { type: "button", class: "kb-file", onClick: () => fileIsMedia(f) ? openViewer(media, media.findIndex(m => m.url === fileUrl(f))) : downloadApi(fileUrl(f), f.name).catch(e => toast(e.message, "err")) }, icon(fileIsMedia(f) ? "camera" : "file", 16), h("span", null, f.name), h("small", null, sizeTxt(f.size))))));
}

/** لوحة حلول مقترحة داخل نموذج الزيارة: تتحدث عند تغيير الماركة/الموديل/العطل */
export function kbPanel(get) {
  const box = h("section", { class: "kb-panel", hidden: true }); let seq = 0, key = "";
  async function refresh() {
    const c = get(); const k = JSON.stringify(c); if (k === key) return; key = k; const my = ++seq;
    if (!c.brand && !c.fault && !c.code) { box.hidden = true; return; }
    try {
      const qs = new URLSearchParams(Object.entries({ brand: c.brand, model: c.model, device: c.device, fault: c.fault, code: c.code }).filter(([, v]) => v)).toString();
      const { items } = await api("GET", `/api/kb?${qs}`); if (my !== seq) return;
      box.hidden = !items.length; box.replaceChildren(h("h4", null, icon("search", 16), ` حلول مقترحة (${fmtNum(items.length)})`), items.slice(0, 6).map(it => kbCard(it)));
    } catch { box.hidden = true; }
  }
  return { el: box, refresh };
}

/** تقييم الضمان: شارة "تحت الضمان / خارج الضمان" */
export function warrantyBadge(get) {
  const el = h("span", { class: "warranty-badge", hidden: true }); let seq = 0, last = "";
  async function refresh() {
    const c = get(), kk = JSON.stringify([c.brand, c.device, c.installDate, c.purchaseDate]); if (kk === last) return; last = kk; const my = ++seq; if (!c.brand) { el.hidden = true; return; }
    try {
      const qs = new URLSearchParams(Object.entries({ brand: c.brand, device: c.device, installDate: c.installDate, purchaseDate: c.purchaseDate }).filter(([, v]) => v)).toString();
      const w = await api("GET", `/api/warranty/check?${qs}`); if (my !== seq) return;
      el.hidden = false; el.className = `warranty-badge ${w.status}`; el.textContent = w.status === "unknown" ? `الضمان: ${w.label}` : `${w.label}${w.until ? ` — حتى ${w.until}` : ""}`;
    } catch { el.hidden = true; }
  }
  return { el, refresh };
}

/* ───── صفحة الإدارة ───── */
export async function kbPage(root, user) {
  const isAdmin = user.role === "admin", canManage = isAdmin || (user.permissions || []).includes("kb_manage");
  const cat = await api("GET", "/api/catalog").catch(() => []), types = await applianceTypes().catch(() => []);
  const brands = cat.map(b => b.name), typeNames = [...new Set([...cat.map(b => b.productType).filter(t => t && t !== HOME), ...types])];
  root.replaceChildren(h("div", { class: "dk-page gk-page" }, pageHead("المعرفة", "مكتبة الأعطال والضمان", "حلول وفيديوهات وصور وملفات PDF لكل ماركة وموديل — تظهر للفني أثناء الزيارة"),
    tabs([{ id: "lib", label: "مكتبة الأعطال", render: lib }, ...(isAdmin ? [{ id: "flt", label: "أعطال الأجهزة", render: b => b.replaceChildren(h("p", { class: "muted" }, "الأعطال المتاحة للاختيار عند فتح البلاغ وفي زيارة الفني — لكل نوع جهاز."), faultsManager()) }] : []), ...(isAdmin ? [{ id: "war", label: "الضمان", render: warranty }] : [])])));

  async function lib(box) {
    const q = h("input", { type: "search", placeholder: "بحث بالعنوان/الكود/العطل…" }), list = h("div", { class: "kb-list" });
    async function load() { const { items } = await api("GET", `/api/kb${q.value.trim() ? `?q=${encodeURIComponent(q.value.trim())}` : ""}`); list.replaceChildren(...(items.length ? items.map(it => kbCard(it, canManage ? { onEdit: () => edit(it), onDelete: async () => { if (await confirmBox(`حذف «${it.title}»؟`, { danger: true, okText: "حذف" })) { await api("DELETE", `/api/kb/${it.id}`); load(); } } } : {})) : [empty("لا توجد عناصر", canManage ? "اضغط «إضافة» لتسجيل أول عطل وحلّه" : "")])); }
    let t; q.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => load().catch(e => toast(e.message, "err")), 300); });
    box.replaceChildren(h("div", { class: "toolbar" }, q, canManage && h("button", { class: "btn gold", type: "button", onClick: () => edit(null) }, icon("plus", 16), " إضافة")), list); await load();
    function edit(it) {
      const sel = (opts, v, ph) => h("select", null, h("option", { value: "" }, ph), opts.map(o => h("option", { value: o, selected: o === v }, o)));
      const brand = sel(brands, it?.brand, "كل الماركات"), model = h("select"), dev = sel(typeNames, it?.deviceKey, "كل الأجهزة"), fault = h("input", { value: it?.fault || "", placeholder: "العطل (اختياري)" }), code = h("input", { value: it?.code || "", placeholder: "كود العطل مثل E1", dir: "ltr" }), title = h("input", { value: it?.title || "", placeholder: "عنوان الحل" }), body = h("textarea", { rows: 6, placeholder: "خطوات الحل…" }, it?.body || "");
      const fillModels = () => { const b = cat.find(x => x.name === brand.value), keep = model.value || it?.model || "", names = b ? b.models.map(m => m.name) : [...new Set(cat.flatMap(x => x.models.map(m => m.name)))].sort(); if (keep && !names.includes(keep)) names.unshift(keep); model.replaceChildren(h("option", { value: "" }, "كل الموديلات"), ...names.map(n => h("option", { value: n }, n))); model.value = keep; };
      brand.addEventListener("change", () => { it = it ? { ...it, model: "" } : it; model.value = ""; fillModels(); }); fillModels();
      const filesBox = h("div", { class: "kb-files" }); let cur = it; const paint = () => filesBox.replaceChildren(...(cur?.files || []).map(f => h("span", { class: "kb-file" }, h("span", null, f.name), h("button", { type: "button", class: "btn small danger", onClick: async () => { await api("DELETE", `/api/kb/files/${f.id}`); cur.files = cur.files.filter(x => x.id !== f.id); paint(); load(); } }, "×")))); paint();
      const pick = h("input", { type: "file", accept: "application/pdf,image/*,video/*", multiple: true, hidden: true });
      pick.addEventListener("change", async () => { if (!cur) return toast("احفظ العنصر أولًا ثم أضف الملفات", "err"); for (const f of pick.files) { try { await api("POST", `/api/kb/${cur.id}/files`, { name: f.name, dataBase64: await readB64(f) }); } catch (e) { toast(`${f.name}: ${e.message}`, "err"); } } pick.value = ""; const { items } = await api("GET", "/api/kb"); cur = items.find(x => x.id === cur.id) || cur; paint(); load(); });
      const err = h("p", { class: "form-error" });
      const m = modal({ title: it ? "تعديل عنصر" : "عنصر جديد", wide: true, body: h("div", null, err, h("div", { class: "form-grid" }, field("الماركة", brand), field("الموديل", model), field("نوع الجهاز", dev), field("العطل", fault), field("كود العطل", code), field("العنوان", title), field("خطوات الحل", body, { wide: true })), h("div", { class: "kb-up" }, h("b", null, "ملفات وفيديوهات وصور"), filesBox, pick, h("button", { type: "button", class: "btn", onClick: () => pick.click() }, icon("plus", 16), " إضافة ملف"))),
        footer: [h("button", { class: "btn gold", type: "button", onClick: async e => { err.textContent = ""; const data = { brand: brand.value, model: model.value.trim(), deviceKey: dev.value, fault: fault.value.trim(), code: code.value.trim(), title: title.value.trim(), body: body.value.trim() }; try { if (it || cur) await api("PUT", `/api/kb/${(cur || it).id}`, data); else { const r = await api("POST", "/api/kb", data); const { items } = await api("GET", "/api/kb"); cur = items.find(x => x.id === r.id); toast("تم الحفظ — يمكنك إضافة ملفات الآن"); load(); return; } m.close(); toast("تم الحفظ"); load(); } catch (ex) { err.textContent = ex.message; } } }, "حفظ")] });
    }
  }
  async function warranty(box) {
    const d = await api("GET", "/api/warranty/rules"), basis = Object.fromEntries(d.basis.map(b => [b.brand, b.basis]));
    const bsel = h("select", null, brands.map(b => h("option", { value: b }, b))), dsel = h("select", null, h("option", { value: "*" }, "كل الأجهزة"), typeNames.map(t => h("option", { value: t }, t))), mon = h("input", { type: "number", min: 0, max: 240, value: 24 });
    const reload = () => warranty(box);
    box.replaceChildren(
      h("section", { class: "card" }, h("h3", null, "سياسة بداية الضمان لكل ماركة"), h("p", { class: "muted" }, "يُحسب الضمان من تاريخ التركيب أو من تاريخ الشراء حسب سياسة كل ماركة."),
        h("div", { class: "kb-basis" }, brands.map(b => { const s = h("select", null, h("option", { value: "install", selected: (basis[b] || "install") === "install" }, "من تاريخ التركيب"), h("option", { value: "purchase", selected: basis[b] === "purchase" }, "من تاريخ الشراء")); s.addEventListener("change", async () => { await api("PUT", "/api/warranty/basis", { brand: b, basis: s.value }); toast("تم الحفظ"); }); return h("div", { class: "kb-brow" }, h("b", null, b), s); }))),
      h("section", { class: "card" }, h("h3", null, "مدة الضمان (بالشهور) لكل ماركة × جهاز"),
        h("div", { class: "form-grid" }, field("الماركة", bsel), field("الجهاز", dsel), field("المدة (شهر)", mon), h("button", { class: "btn gold", type: "button", onClick: async () => { try { await api("PUT", "/api/warranty/rules", { brand: bsel.value, deviceKey: dsel.value, months: Number(mon.value) }); toast("تم الحفظ"); reload(); } catch (e) { toast(e.message, "err"); } } }, "حفظ المدة")),
        d.rules.length ? h("div", { class: "table-wrap" }, h("table", { class: "tbl" }, h("thead", null, h("tr", null, ["الماركة", "الجهاز", "المدة", "الأساس", ""].map(x => h("th", null, x)))), h("tbody", null, d.rules.map(r => h("tr", null, h("td", null, r.brand), h("td", null, r.deviceKey === "*" ? "كل الأجهزة" : r.deviceKey), h("td", null, `${r.months} شهر`), h("td", null, basis[r.brand] === "purchase" ? "الشراء" : "التركيب"), h("td", null, h("button", { class: "btn small danger", type: "button", onClick: async () => { await api("DELETE", `/api/warranty/rules/${r.id}`); reload(); } }, "حذف"))))))) : empty("لا توجد مدد بعد", "أضف مدة الضمان لكل ماركة وجهاز")));
  }
}
