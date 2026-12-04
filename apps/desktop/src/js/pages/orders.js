import { orderOpsPanel, orderFormExtras } from "./field.js";
import { orderNo } from "../orderno.js";
/* البلاغات والتوزيع — مساحة عمل رئيسي/تفاصيل: شبكة كثيفة بتحديد متعدد + لوحة تفاصيل جانبية + شريط توزيع جماعي */
import { waTemplates } from "../whatsapp.js";
import { applianceSelect, faultSelect, deviceKeyOf } from "../appliance.js";
import { openInvoice, openFeedbackLink, openComplaintForm, openImport } from "./extras.js";
import { hasPerm, h, icon, api, toast, modal, confirmBox, field, fmtDate, fmtDateTime, fmtNum, statusBadge, waLink, empty, skeleton, fileGrid, split, seg, ctxMenu, pill, kv, paneHead, pageHead, pageKeys, kk } from "../dk.js";

const STATUS = [["all", "الكل"], ["new", "جديد"], ["assigned", "مُسند"], ["opened", "تم الفتح"], ["needs_parts", "قطع غيار"], ["pending_followup", "قيد المتابعة"], ["completed", "تمت"], ["cancelled", "ملغاة"]];
const PRODUCT_TYPES = ["تكييف", "أجهزة منزلية"];
const CLOSED = ["completed", "cancelled", "pending_followup"];
let editHook = null;
const SPECIAL = { overdue: "البلاغات المتأخرة", unassigned: "بانتظار التوزيع", today: "مواعيد اليوم", open: "المفتوحة حاليًا", unopened: "لم تصل للفني بعد" };
const EVENT_LABELS = { order_created: "إنشاء البلاغ", assigned: "توزيع على فني", technician_opened: "الفني فتح البلاغ واستلمه", technician_submitted: "إغلاق الزيارة من الفني", parts_visit_resumed: "استكمال زيارة قطع الغيار", followup_approved: "اعتماد المتابعة", followup_cancelled: "إلغاء من المتابعة", followup_returned: "إعادة للفني", visit_reopened: "إعادة فتح الزيارة" };
let catalog = null; const loadCatalog = async () => catalog ||= await api("GET", "/api/catalog");
const todayStr = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

export async function orders(root, user, params = {}) {
  const canWrite = hasPerm(user, "orders_manage");
  const st = { status: STATUS.some(([v]) => v === params.status) ? params.status : "all", search: "", offset: 0, limit: 50, f: SPECIAL[params.f] ? params.f : "", technician: /^\d+$/.test(params.tech || "") ? params.tech : "", from: /^\d{4}-\d{2}-\d{2}$/.test(params.from || "") ? params.from : "", to: /^\d{4}-\d{2}-\d{2}$/.test(params.to || "") ? params.to : "", when: ["upcoming", "past_open"].includes(params.when) ? params.when : "" };
  const selected = new Set(); let technicians = [], items = [], total = 0, focusId = null, openId = null, seq = 0;
  const S = split({ paneW: 470 }); S.el.classList.add("orders-split");

  /* ───── أدوات التصفية ───── */
  const searchIn = h("input", { type: "search", placeholder: "بحث: الاسم / الهاتف / السيريال / رقم الشركة الأم / رقم البلاغ   ( / )", "aria-label": "بحث" });
  let timer; searchIn.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => { st.search = searchIn.value.trim(); st.offset = 0; load(); }, 280); });
  const fromIn = h("input", { type: "date", "aria-label": "من تاريخ", value: st.from }), toIn = h("input", { type: "date", "aria-label": "إلى تاريخ", value: st.to });
  const activeQuick = () => st.when || (st.from && st.from === st.to && st.from === todayStr() ? "today" : (!st.from && !st.to ? "" : "custom"));
  const setRange = (from, to, when = "") => { Object.assign(st, { from, to, when, offset: 0 }); fromIn.value = from; toIn.value = to; load(); drawDate(); };
  const dateSeg = h("div"); function drawDate() { dateSeg.replaceChildren(seg([["", "كل التواريخ"], ["today", "اليوم"], ["past_open", "قديمة مفتوحة"], ["upcoming", "قادمة"], ...(activeQuick() === "custom" ? [["custom", "مخصص"]] : [])], activeQuick(), k => k === "today" ? setRange(todayStr(), todayStr()) : k === "custom" ? 0 : k ? setRange("", "", k) : setRange("", ""))); }
  fromIn.addEventListener("change", () => { Object.assign(st, { from: fromIn.value, when: "", offset: 0 }); drawDate(); load(); }); toIn.addEventListener("change", () => { Object.assign(st, { to: toIn.value, when: "", offset: 0 }); drawDate(); load(); });
  drawDate();
  const statusSeg = seg(STATUS, st.status, v => { st.status = v; st.offset = 0; load(); });
  const note = h("div", { class: "dk-note", hidden: true });
  const drawNote = () => {
    const parts = []; if (st.f) parts.push(SPECIAL[st.f]); if (st.technician) parts.push(`الفني: ${technicians.find(t => String(t.id) === st.technician)?.displayName || `#${st.technician}`}`);
    note.hidden = !parts.length; note.replaceChildren(...(parts.length ? [icon("search", 14), h("span", null, `تصفية نشطة: ${parts.join(" · ")}`), h("button", { type: "button", class: "dk-link", onClick: () => { st.f = ""; st.technician = ""; st.offset = 0; if (location.hash.includes("?")) history.replaceState(null, "", "#/orders"); load(); } }, "إلغاء التصفية")] : []));
  };

  /* ───── شريط التوزيع الجماعي العائم ───── */
  const bulkTech = h("select", { "aria-label": "الفني" }, h("option", { value: "" }, "اختر الفني…")), bulkDate = h("input", { type: "date", "aria-label": "الموعد" });
  const bulk = h("div", { class: "dk-bulk", hidden: true, role: "region", "aria-label": "توزيع جماعي" });
  function drawBulk() {
    bulk.hidden = !selected.size;
    bulk.replaceChildren(h("div", { class: "bulk-n" }, h("b", { class: "num" }, fmtNum(selected.size)), h("span", null, "زيارة محددة")), h("span", { class: "bulk-sep" }), h("label", null, h("small", null, "الفني"), bulkTech), h("label", null, h("small", null, "الموعد (اختياري)"), bulkDate), h("span", { class: "dk-grow" }),
      h("button", { type: "button", class: "dk-btn ghost", onClick: () => { selected.clear(); paintChecks(); drawBulk(); } }, "إلغاء التحديد"),
      h("button", { type: "button", class: "dk-btn gold", disabled: !selected.size, onClick: async e => {
        if (!bulkTech.value) return toast("اختر الفني الذي ستُوزع عليه الزيارات", "err");
        const b = e.currentTarget; b.disabled = true;
        try { const r = await api("POST", "/api/orders/assign-bulk", { orderIds: [...selected], technicianId: Number(bulkTech.value), ...(bulkDate.value ? { scheduledFor: bulkDate.value } : {}) }); selected.clear(); bulkDate.value = ""; bulkTech.value = ""; drawBulk(); toast(`تم توزيع ${r.assigned} زيارة على ${r.technician}`); load(); window.dispatchEvent(new Event("golden:badges")); }
        catch (x) { toast(x.message, "err"); b.disabled = false; }
      } }, icon("check", 15), "توزيع المحدد"));
  }
  const MAXSEL = 100;
  function toggle(id, on) { if (on && selected.size >= MAXSEL && !selected.has(id)) { toast("الحد الأقصى 100 زيارة في التوزيع الواحد", "err"); return false; } on ? selected.add(id) : selected.delete(id); drawBulk(); return true; }
  function paintChecks() { S.list.querySelectorAll("tr[data-id]").forEach(tr => { const c = tr.querySelector("input[type=checkbox]"), on = selected.has(Number(tr.dataset.id)); if (c) c.checked = on; tr.classList.toggle("sel", on); }); const all = S.list.querySelector("thead input"); if (all) { const ids = eligibleIds(); all.checked = ids.length > 0 && ids.every(i => selected.has(i)); all.indeterminate = !all.checked && ids.some(i => selected.has(i)); } }
  const eligibleIds = () => items.filter(o => !CLOSED.includes(o.status)).map(o => o.id);

  /* ───── الشبكة ───── */
  const gridBox = h("div", { class: "dk-gridbox", tabindex: -1 }), pager = h("div", { class: "dk-pager" });
  S.list.append(h("div", { class: "dk-orders-top" }, h("div", { class: "dk-search" }, icon("search", 15), searchIn), statusSeg), h("div", { class: "dk-orders-top sub" }, h("span", { class: "dk-lbl" }, icon("calendar", 14), "التاريخ"), dateSeg, h("label", { class: "dk-datef" }, h("small", null, "من"), fromIn), h("label", { class: "dk-datef" }, h("small", null, "إلى"), toIn), h("small", { class: "dk-hint" }, "المنتهية قبل اليوم تختفي من هذه القائمة وتبقى في الأرشيف — اختر تاريخًا لعرضها.")), note, gridBox, pager, bulk);

  const th = (t, cls = "") => h("th", { class: cls }, t);
  async function load() {
    const my = ++seq; gridBox.replaceChildren(skeleton(9)); drawNote();
    try {
      const qs = new URLSearchParams({ status: st.status, limit: st.limit, offset: st.offset, ...(st.search ? { search: st.search } : {}), ...(st.f ? { f: st.f } : {}), ...(st.technician ? { technician: st.technician } : {}), ...(st.from ? { from: st.from } : {}), ...(st.to ? { to: st.to } : {}), ...(st.when ? { when: st.when } : {}), ...(st.status === "all" && !st.search && !st.from && !st.to && !st.when ? { hideDone: "1" } : {}) });
      const r = await api("GET", `/api/orders?${qs}`); if (my !== seq) return;
      items = r.items; total = r.total;
      if (!items.length) { gridBox.replaceChildren(empty("لا توجد بلاغات مطابقة", st.search ? "جرّب كلمة بحث أخرى" : "غيّر التصفية أو أضف بلاغًا جديدًا")); pager.replaceChildren(); return; }
      const allBox = canWrite && h("input", { type: "checkbox", "aria-label": "تحديد كل بلاغات الصفحة", onChange: e => { const ids = eligibleIds(); if (e.currentTarget.checked) { for (const id of ids) { if (!toggle(id, true)) break; } } else ids.forEach(id => selected.delete(id)); drawBulk(); paintChecks(); } });
      const rows = items.map(o => {
        const ok = !CLOSED.includes(o.status);
        const tr = h("tr", { "data-id": o.id, tabindex: -1, class: `${o.id === openId ? "open" : ""} ${selected.has(o.id) ? "sel" : ""} ${o.overdue ? "overdue" : ""}`, onClick: () => select(o.id, true), onDblclick: () => openPane(o.id), onContextmenu: e => { e.preventDefault(); select(o.id); menu(e.clientX, e.clientY, o); } },
          canWrite && h("td", { class: "ck", onClick: e => e.stopPropagation() }, h("input", { type: "checkbox", disabled: !ok, title: ok ? "تحديد للتوزيع" : "زيارة مغلقة — لا يمكن توزيعها", "aria-label": `تحديد بلاغ ${orderNo(o)}`, checked: selected.has(o.id), onChange: e => { if (!toggle(o.id, e.currentTarget.checked)) e.currentTarget.checked = false; tr.classList.toggle("sel", selected.has(o.id)); paintChecks(); } })),
          h("td", { class: "num id" }, `#${orderNo(o)}`), h("td", { class: "num" }, o.globalVisitNumber || h("span", { class: "dim" }, "—")),
          h("td", { class: "cust" }, h("b", null, o.customerName), h("small", { class: "num" }, [o.phone1, o.phone2].filter(Boolean).join(" · "))),
          h("td", null, h("b", null, [o.productType, o.applianceType].filter(Boolean).join(" · ") || "غير محدد"), h("small", null, [o.brand, o.model].filter(Boolean).join(" ") || (o.visitType === "installation" ? "تركيب" : "صيانة"))),
          h("td", { class: "trunc" }, o.address || "—"), h("td", null, statusBadge(o.status, o.statusLabel), o.isUrgent && pill("عاجل", "red"), o.overdue && pill("متأخر", "red"), seenLine(o)), h("td", null, o.technicianName || h("span", { class: "dim" }, "غير موزّع")), h("td", { class: "num" }, fmtDate(o.scheduledFor || o.createdAt)));
        return tr;
      });
      gridBox.replaceChildren(h("div", { class: "dk-gridwrap" }, h("table", { class: "dk-grid orders" }, h("thead", null, h("tr", null, canWrite && h("th", { class: "ck" }, allBox), th("رقم"), th("الشركة الأم"), th("العميل"), th("الجهاز"), th("العنوان"), th("الحالة"), th("الفني"), th("الموعد"))), h("tbody", null, rows))));
      if (!focusId || !items.some(o => o.id === focusId)) focusId = items[0].id; select(focusId, false, false); paintChecks();
      const pages = Math.ceil(total / st.limit), cur = Math.floor(st.offset / st.limit) + 1;
      pager.replaceChildren(h("span", null, `${fmtNum(total)} بلاغ`), h("span", { class: "dk-keys" }, h("kbd", null, "J"), h("kbd", null, "K"), " تنقّل ", h("kbd", null, "Enter"), " تفاصيل ", h("kbd", null, "Space"), " تحديد ", h("kbd", null, "Ctrl+A"), " تحديد الكل"), h("span", { class: "dk-grow" }),
        pages > 1 && h("div", { class: "dk-pg" }, h("button", { type: "button", class: "dk-btn sm", disabled: cur <= 1, onClick: () => { st.offset -= st.limit; load(); } }, "السابق"), h("span", { class: "num" }, `${fmtNum(cur)} / ${fmtNum(pages)}`), h("button", { type: "button", class: "dk-btn sm", disabled: cur >= pages, onClick: () => { st.offset += st.limit; load(); } }, "التالي")));
      if (openId && items.some(o => o.id === openId)) { /* يبقى مفتوحًا */ }
    } catch (e) { if (my === seq) gridBox.replaceChildren(h("div", { class: "form-error" }, e.message)); }
  }
  function select(id, scroll = false, focus = true) { focusId = id; S.list.querySelectorAll("tr.cur").forEach(r => r.classList.remove("cur")); const tr = S.list.querySelector(`tr[data-id="${id}"]`); if (tr) { tr.classList.add("cur"); if (scroll !== false || focus) tr.scrollIntoView({ block: "nearest" }); } }
  function move(d) { const i = items.findIndex(o => o.id === focusId), n = items[Math.max(0, Math.min(items.length - 1, i + d))]; if (n) { select(n.id, true); if (S.el.classList.contains("has-pane")) openPane(n.id); } }
  function menu(x, y, o) {
    ctxMenu(x, y, [{ icon: "orders", label: "فتح التفاصيل", run: () => openPane(o.id) }, ...(canWrite ? [{ icon: "edit", label: "تعديل بيانات البلاغ", run: () => newOrder(o) }] : []),
      canWrite && !CLOSED.includes(o.status) && { icon: "check", label: selected.has(o.id) ? "إلغاء تحديد التوزيع" : "تحديد للتوزيع", run: () => { toggle(o.id, !selected.has(o.id)); paintChecks(); } },
      o.phone1 && { icon: "phone", label: `نسخ الهاتف ${o.phone1}`, run: () => { navigator.clipboard?.writeText(o.phone1); toast("تم نسخ الرقم"); } },
      "-", { icon: "copy", label: "نسخ رقم البلاغ", run: () => { navigator.clipboard?.writeText(String(orderNo(o))); toast("تم النسخ"); } }].filter(Boolean));
  }

  /* ───── لوحة التفاصيل ───── */
  editHook = newOrder;
  async function openPane(id) {
    openId = id; S.list.querySelectorAll("tr.open").forEach(r => r.classList.remove("open")); S.list.querySelector(`tr[data-id="${id}"]`)?.classList.add("open");
    const body = h("div", { class: "dk-pane-body" }, skeleton(8));
    S.openPane(h("div", { class: "dk-pane-in" }, paneHead("تفاصيل البلاغ", "جارٍ التحميل…", closePane), body));
    await renderOrderDetail(body, id, user, { onChange: () => { load(); window.dispatchEvent(new Event("golden:badges")); }, header: S.pane.querySelector(".dk-pane-head"), reopen: () => openPane(id) });
  }
  function closePane() { openId = null; S.closePane(); S.list.querySelectorAll("tr.open").forEach(r => r.classList.remove("open")); }
  pageKeys(root, e => {
    if (e.target.matches("input,textarea,select") && e.key !== "Escape") return; if (document.querySelector(".overlay,.dk-pal-overlay")) return;
    const k = kk(e);
    if (k === "j" || e.key === "ArrowDown") { e.preventDefault(); move(1); } else if (k === "k" || e.key === "ArrowUp") { e.preventDefault(); move(-1); }
    else if (e.key === "Enter" && focusId) { e.preventDefault(); openPane(focusId); } else if (e.key === "Escape") closePane();
    else if (k === " " && canWrite && focusId) { const o = items.find(x => x.id === focusId); if (o && !CLOSED.includes(o.status)) { e.preventDefault(); toggle(o.id, !selected.has(o.id)); paintChecks(); } }
    else if (e.ctrlKey && k === "a" && canWrite) { e.preventDefault(); for (const id of eligibleIds()) if (!toggle(id, true)) break; paintChecks(); }
    else if (k === "/") { e.preventDefault(); searchIn.focus(); }
  });

  /* ───── بلاغ جديد ───── */
  function newOrder(ex = null) {
    if (ex && !ex.id) ex = null;   // لو جاء من onClick يكون حدثًا وليس بلاغًا
    const f = {}; const inp = (k, a = {}) => (f[k] = h("input", { id: `o-${k}`, ...a }));
    inp("customerName", { placeholder: "الاسم الكامل", autocomplete: "off" }); inp("phone1", { type: "tel", inputmode: "tel", placeholder: "01xxxxxxxxx" }); inp("phone2", { type: "tel", inputmode: "tel" }); inp("email", { type: "email" }); inp("address"); inp("locationUrl", { placeholder: "https://maps.google.com/…" }); inp("serialNumber"); inp("globalVisitNumber", { placeholder: "رقم مسلسل الشركة الأم" }); inp("scheduledFor", { type: "date" }); inp("externalId");
    f.productType = h("select", null, h("option", { value: "" }, "اختر…"), PRODUCT_TYPES.map(t => h("option", { value: t }, t))); f.applianceType = applianceSelect(f.productType, ex?.applianceType, ["admin"].includes(user?.role)); f.reportedFault = faultSelect(() => deviceKeyOf(f.productType.value, f.applianceType.value), ex?.reportedFault, ["admin"].includes(user?.role), [f.productType, f.applianceType]); f.visitType = h("select", null, h("option", { value: "maintenance" }, "صيانة"), h("option", { value: "installation" }, "تركيب"));
    f.brand = h("select", null, h("option", { value: "" }, "اختر الماركة…")); f.model = h("select", null, h("option", { value: "" }, "اختر الموديل…")); f.notes = h("textarea", { placeholder: "أي تفاصيل تفيد الفني" });
    loadCatalog().then(c => { c.forEach(b => f.brand.append(h("option", { value: b.name }, b.name))); if (ex) { if (ex.brand && ![...f.brand.options].some(o => o.value === ex.brand)) f.brand.append(h("option", { value: ex.brand }, ex.brand)); f.brand.value = ex.brand || ""; f.brand.dispatchEvent(new Event("change")); if (ex.model && ![...f.model.options].some(o => o.value === ex.model)) f.model.append(h("option", { value: ex.model }, ex.model)); f.model.value = ex.model || ""; } }).catch(() => {});
    if (ex) for (const k of Object.keys(f)) if (k !== "brand" && k !== "model") f[k].value = ex[k] ?? "";
    f.brand.addEventListener("change", () => { f.model.replaceChildren(h("option", { value: "" }, "اختر الموديل…")); catalog?.find(x => x.name === f.brand.value)?.models.forEach(x => f.model.append(h("option", { value: x.name }, x.name))); });
    const err = h("div", { class: "form-error", hidden: true }), dupBox = h("div");
    const extras = orderFormExtras(f, !ex);
    const save = async (confirmDuplicates = false) => {
      err.hidden = true; const body = Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value])); if (confirmDuplicates) body.confirmDuplicates = true;
      Object.values(f).forEach(el => el.classList.remove("invalid")); if (!body.customerName.trim()) { f.customerName.classList.add("invalid"); err.textContent = "اسم العميل مطلوب"; err.hidden = false; return; }
      btn.disabled = true;
      try {
        const r = ex ? await api("PATCH", `/api/orders/${ex.id}`, body) : await api("POST", "/api/orders", body);
        if (!ex && !r.needsConfirmation) await extras.after(r);
        if (r.needsConfirmation) { dupBox.replaceChildren(h("div", { class: "dk-dups" }, h("h4", null, "يوجد بلاغات مشابهة، راجعها قبل الحفظ"), r.duplicates.map(x => h("div", null, h("b", null, `#${orderNo(x)} ${x.customerName}`), h("small", null, `${x.statusLabel} · تطابق: ${x.reasons.join(" + ")}`))), h("button", { type: "button", class: "dk-btn gold", onClick: () => save(true) }, "حفظ كبلاغ جديد رغم ذلك"))); btn.disabled = false; return; }
        toast(ex ? "تم حفظ التعديلات" : `تم إنشاء البلاغ #${orderNo(r)}`); m.close(); load(); window.dispatchEvent(new Event("golden:badges"));
      } catch (e) { err.textContent = e.message; err.hidden = false; btn.disabled = false; }
    };
    const btn = h("button", { class: "dk-btn gold", type: "button", onClick: () => save() }, ex ? "حفظ التعديلات" : "حفظ البلاغ");
    const m = modal({ title: ex ? `تعديل البلاغ #${orderNo(ex)}` : "بلاغ صيانة جديد", subtitle: ex ? "عدّل البيانات بدل الحذف وإعادة الرفع" : "إضافة يدوية", side: true, body: h("div", null, err, h("div", { class: "form-grid" }, field("اسم العميل *", f.customerName), field("الهاتف *", f.phone1), field("هاتف آخر", f.phone2), field("البريد الإلكتروني", f.email), field("نوع المنتج", f.productType), field("نوع الجهاز المنزلي", f.applianceType), field("وصف العطل", f.reportedFault), field("نوع الزيارة", f.visitType), field("الماركة", f.brand), field("الموديل", f.model), field("السيريال", f.serialNumber), field("رقم مسلسل الشركة الأم", f.globalVisitNumber, { hint: "بيانات البلاغ؛ لا يكتبها الفني" }), field("الموعد المطلوب", f.scheduledFor), field("العنوان", f.address, { wide: true }), field("رابط الموقع", f.locationUrl, { wide: true }), field("رقم خارجي (اختياري)", f.externalId), field("ملاحظات", f.notes, { wide: true })), dupBox), footer: [h("button", { class: "btn ghost", type: "button", onClick: () => m.close() }, "إلغاء"), btn] });
    f.customerName.focus();
  }

  root.replaceChildren(h("div", { class: "dk-page full orders-page" }, pageHead("التشغيل اليومي", "البلاغات والتوزيع", "حدّد عدة زيارات بالـ checkbox ووزّعها على فني واحد دفعة واحدة", canWrite ? [h("button", { class: "dk-btn", type: "button", onClick: () => openImport(load) }, icon("upload", 15), "استيراد ملف"), h("button", { class: "dk-btn gold", type: "button", onClick: newOrder }, icon("plus", 15), "بلاغ جديد")] : null), S.el));
  if (canWrite) api("GET", "/api/accounts").then(list => { technicians = list.filter(a => a.role === "technician" && !a.disabled); bulkTech.replaceChildren(h("option", { value: "" }, "اختر الفني…"), technicians.map(t => h("option", { value: t.id }, t.displayName))); drawBulk(); drawNote(); }).catch(() => {});
  if (params.new && canWrite) setTimeout(newOrder, 150);
  await load(); gridBox.focus();
}

/* ───── تفاصيل البلاغ (تُستعمل في اللوحة الجانبية وفي الدرج) ───── */
export async function renderOrderDetail(box, id, user, { onChange = () => {}, header, reopen } = {}) {
  const canAssign = hasPerm(user, "orders_manage");
  try {
    const { order: o, visits, timeline, history } = await api("GET", `/api/orders/${id}`);
    if (header) { header.querySelector("small").textContent = `#${orderNo(o)}`; header.querySelector("h3").textContent = o.customerName; }
    const wa = waLink(o.phone1, `مرحبًا ${o.customerName}، معك مركز Golden للصيانة بخصوص طلبك رقم ${orderNo(o)}.`);
    const act = (ico, label, fn, cls = "") => h("button", { type: "button", class: `dk-chipbtn ${cls}`, onClick: fn }, icon(ico, 14), label);
    const link = (ico, label, href, ext) => h("a", { class: "dk-chipbtn", href, ...(ext ? { target: "_blank", rel: "noopener" } : {}) }, icon(ico, 14), label);
    const sect = (title, ...kids) => h("section", { class: "dk-sect" }, h("h4", null, title), ...kids);
    box.replaceChildren(
      h("div", { class: "dk-lead" }, statusBadge(o.status, o.statusLabel), o.overdue && pill("متأخر", "red"), seenLine(o), hasPerm(user, "orders_manage") && editHook && h("button", { class: "dk-btn sm", type: "button", onClick: () => editHook(o) }, icon("edit", 14), "تعديل"), h("div", { class: "dk-chips" }, o.phone1 && link("phone", o.phone1, `tel:${o.phone1}`), o.phone2 && link("phone", o.phone2, `tel:${o.phone2}`), wa && h("button", { class: "dk-chipbtn", type: "button", onClick: () => waTemplates(o, user) }, icon("chat", 14), "واتساب ▾"), o.locationUrl && link("pin", "الموقع", o.locationUrl, true))),
      h("div", { class: "dk-kvs" }, kv("رقم البلاغ", o.orderNumber ?? o.id), kv("الشركة الأم", o.globalVisitNumber), kv("نوع المنتج", [o.productType, o.applianceType].filter(Boolean).join(" · ")), kv("نوع الزيارة", o.visitType === "installation" ? "تركيب" : "صيانة"), kv("الجهاز", [o.brand, o.model].filter(Boolean).join(" ")), kv("السيريال", o.serialNumber), kv("الفني", o.technicianName), kv("الموعد", o.scheduledFor ? fmtDate(o.scheduledFor) : ""), kv("البريد", o.email), kv("العنوان", o.address, true), o.notes && kv("ملاحظات", o.notes, true)),
      canAssign && !CLOSED.includes(o.status) && assignBox(o, () => { onChange(); reopen ? reopen() : 0; }),
      orderOpsPanel(o, user, () => { onChange(); reopen ? reopen() : renderOrderDetail(box, id, user, { onChange, header, reopen }); }),
      history.length > 0 && sect("بلاغات مرتبطة (نفس الهاتف أو السيريال)", history.map(x => h("div", { class: "dk-rel" }, h("b", null, `#${orderNo(x)} ${x.customerName}`), h("small", null, `${x.statusLabel} · ${x.reasons.join(" + ")} · ${fmtDate(x.createdAt)}`)))),
      sect(`سجل الزيارات (${fmtNum(visits.length)})`, visits.length ? visits.map(v => visitCard(v, user, o, () => { onChange(); reopen ? reopen() : renderOrderDetail(box, id, user, { onChange, header, reopen }); })) : h("p", { class: "dk-dim" }, "لا توجد زيارات مسجلة بعد.")),
      sect("سجل الحركة", h("ol", { class: "dk-timeline" }, timeline.map(t => h("li", null, h("b", null, EVENT_LABELS[t.type] || t.type, t.actor ? ` · ${t.actor}` : ""), t.details && h("span", null, t.details), h("small", null, fmtDateTime(t.created_at)))))),
      user.role === "admin" && h("div", { class: "dk-danger-zone" }, h("button", { type: "button", class: "dk-btn danger sm", onClick: async () => { if (await confirmBox(`سيتم حذف البلاغ #${o.orderNumber ?? id} وكل زياراته نهائيًا.`, { okText: "حذف نهائي", danger: true })) { await api("DELETE", `/api/orders/${id}`); toast("تم حذف البلاغ"); onChange(); box.replaceChildren(empty("تم حذف البلاغ")); } } }, "حذف البلاغ")));
  } catch (e) { box.replaceChildren(h("div", { class: "form-error" }, e.message)); }
}
export async function openOrder(id, user, load = () => {}) {
  const m = modal({ title: "تفاصيل البلاغ", subtitle: "جارٍ التحميل…", side: true, body: skeleton() });
  const box = h("div", { class: "dk-pane-body" }); m.body.replaceChildren(box);
  const fake = h("div", null, h("small"), h("h3")); const sync = () => { m.box.querySelector(".modal-head .eyebrow").textContent = fake.querySelector("small").textContent; m.box.querySelector(".modal-head h2").textContent = fake.querySelector("h3").textContent; };
  await renderOrderDetail(box, id, user, { onChange: () => { load(); }, header: fake, reopen: () => { m.close(); openOrder(id, user, load); } }); sync();
}

function assignBox(o, done) {
  const sel = h("select", { "aria-label": "اختر الفني" }, h("option", { value: "" }, "اختر فنيًا…")), date = h("input", { type: "date", value: o.scheduledFor || "" });
  api("GET", "/api/accounts").then(list => list.filter(a => a.role === "technician" && !a.disabled).forEach(a => sel.append(h("option", { value: a.id, selected: a.id === o.assignedTo }, a.displayName)))).catch(() => {});
  return h("section", { class: "dk-sect assign" }, h("h4", null, o.assignedTo ? "إعادة التوزيع" : "توزيع على فني"), h("div", { class: "dk-inline" }, sel, date, h("button", { type: "button", class: "dk-btn gold", onClick: async e => { if (!sel.value) return toast("اختر الفني أولاً", "err"); const b = e.currentTarget; b.disabled = true; try { await api("POST", `/api/orders/${o.id}/assign`, { technicianId: Number(sel.value), scheduledFor: date.value || null }); toast("تم توزيع البلاغ"); done(); } catch (x) { toast(x.message, "err"); b.disabled = false; } } }, "تأكيد")));
}

function visitCard(v, user, o, refresh) {
  const closed = ["completed", "pending_followup", "not_completed", "cancelled", "reopened"].includes(v.status), canFeedback = hasPerm(user, "followup"), canComplain = hasPerm(user, "complaint_create");
  return h("article", { class: "dk-visit" }, h("header", null, h("span", null, statusBadge(v.status, v.statusLabel), v.isRepeat && pill("زيارة مكررة", "red")), h("small", null, `${v.technicianName} · ${fmtDateTime(v.submittedAt)}`)),
    h("p", null, v.report || v.postponeReason || "بدون تقرير"), deviceDatesLine(v, user, refresh),
    v.globalVisitNumber && h("small", { class: "dk-dim" }, `رقم الزيارة في الشركة الأم: ${v.globalVisitNumber}`),
    v.customerSignatureAbsent && h("small", { class: "dk-dim blk" }, `لم يوقّع العميل: ${v.customerSignatureReason || "—"}`),
    v.parts.length > 0 && h("small", { class: "dk-dim blk" }, "القطع: " + v.parts.map(p => `${p.itemName} ×${p.qty}`).join("، ")),
    v.files.length > 0 && fileGrid(v.files),
    closed && h("div", { class: "dk-chips" }, h("button", { type: "button", class: "dk-chipbtn", onClick: () => openInvoice(v.id) }, "الفاتورة"), canFeedback && ["completed", "pending_followup"].includes(v.status) && h("button", { type: "button", class: "dk-chipbtn", onClick: () => openFeedbackLink(v.id) }, "رابط تقييم العميل"), canComplain && v.status !== "reopened" && h("button", { type: "button", class: "dk-chipbtn", onClick: () => openComplaintForm(o.id, undefined, o.orderNumber, v.id) }, "تسجيل شكوى")),
    v.comments.map(c => h("div", { class: "dk-comment" }, c.body, h("small", null, `${c.author} · ${fmtDateTime(c.created_at)}`))));
}

/** تواريخ التركيب والشراء المحفوظة مع سيريال الجهاز (تُعدَّل فقط لمن يملك الصلاحية) */
export function deviceDatesLine(v, user, onChange) {
  if (!v.serialNumber && !v.installDate && !v.purchaseDate) return null;
  const canEdit = hasPerm(user, "device_dates") && v.serialNumber;
  return h("div", { class: "dk-devdates" }, h("span", null, "التركيب: ", h("b", null, v.installDate ? fmtDate(v.installDate) : "—")), h("span", null, "الشراء: ", h("b", null, v.purchaseDate ? fmtDate(v.purchaseDate) : "—")),
    (v.installDate || v.purchaseDate) && h("span", { class: "lock", title: "محفوظ مع سيريال الجهاز ولا يعدّله الفني" }, icon("lock", 12), "مقفول للفني"),
    canEdit && h("button", { type: "button", class: "dk-chipbtn", onClick: () => editDeviceDates(v.serialNumber, v, onChange) }, icon("edit", 13), "تعديل التواريخ"));
}
export function editDeviceDates(serial, cur = {}, done = () => {}) {
  const todayS = new Date().toLocaleDateString("en-CA"), inst = h("input", { type: "date", max: todayS, value: cur.installDate || "" }), buy = h("input", { type: "date", max: todayS, value: cur.purchaseDate || "" }), err = h("div", { class: "form-error", hidden: true });
  let m; const save = h("button", { class: "dk-btn gold", type: "button", onClick: async e => { const b = e.currentTarget; b.disabled = true; try { await api("PUT", "/api/devices/dates", { serialNumber: serial, installDate: inst.value || null, purchaseDate: buy.value || null }); toast("تم حفظ التواريخ لهذا الجهاز"); m.close(); done(); } catch (x) { err.textContent = x.message; err.hidden = false; b.disabled = false; } } }, "حفظ");
  m = modal({ title: "تواريخ الجهاز", subtitle: `السيريال: ${serial}`, body: h("div", { class: "form-grid" }, err, field("تاريخ التركيب", inst), field("تاريخ الشراء", buy)), footer: [h("button", { class: "btn ghost", type: "button", onClick: () => m.close() }, "إلغاء"), save] });
}

function seenLine(o) {
  if (!o.assignedTo || ["completed", "cancelled", "pending_followup", "not_completed"].includes(o.status)) return null;
  return o.openedAt ? h("small", { class: "dk-seen ok", title: fmtDateTime(o.openedAt) }, "✓ وصلت للفني") : h("small", { class: "dk-seen no" }, "لم تصل بعد بعد");
}
