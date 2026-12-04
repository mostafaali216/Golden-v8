import { orderOpsPanel, orderFormExtras } from "./field.js";
import { orderNo } from "../orderno.js";
/* البلاغات والتوزيع — بطاقات + تبويبات حالة + سحب للإجراءات + تحديد متعدد (checkbox على كل زيارة) + شريط توزيع عائم */
import { applianceSelect, faultSelect, deviceKeyOf } from "../appliance.js";
import { openInvoice, openFeedbackLink, openComplaintForm, openImport } from "./extras.js";
import { hasPerm } from "../ui.js";
import { gkFiles, deviceDates, h, gi, api, toast, fmtNum, openSheet, confirmSheet, btn, pill, field, errBox, showErr, empty, skel, chips, searchBox, row, group, kv, fab, stagger, swipeRow, wa, shortDate, shortTime, statusPill, techs, buzz, page, avatarMini } from "../gk.js";

const FILTERS = [["all", "الكل"], ["new", "جديد"], ["assigned", "مُسند"], ["opened", "تم الفتح"], ["needs_parts", "قطع غيار"], ["pending_followup", "قيد المتابعة"], ["completed", "تمت"], ["cancelled", "ملغاة"]];
const SPECIAL = { unopened: "لم تصل للفني بعد",  overdue: "المتأخرة", unassigned: "بانتظار التوزيع", today: "مواعيد اليوم", open: "المفتوحة حاليًا" };
const PRODUCT_TYPES = ["تكييف", "أجهزة منزلية"];
const NOT_ASSIGNABLE = ["completed", "cancelled", "pending_followup"];
let catalog = null; const loadCatalog = async () => catalog ||= await api("GET", "/api/catalog");
const EVENT_LABELS = { order_created: "إنشاء البلاغ", assigned: "توزيع على فني", technician_opened: "الفني فتح البلاغ", technician_submitted: "إغلاق الزيارة من الفني", parts_visit_resumed: "استكمال زيارة قطع الغيار", followup_approved: "اعتماد المتابعة", followup_cancelled: "إلغاء من المتابعة", followup_returned: "إعادة للفني", visit_reopened: "إعادة فتح الزيارة" };

export async function orders(root, user, params = {}) {
  const canWrite = hasPerm(user, "orders_manage");
  const S = { status: FILTERS.some(([v]) => v === params.status) ? params.status : "all", search: "", offset: 0, limit: 30, f: SPECIAL[params.f] ? params.f : "", technician: /^\d+$/.test(params.tech || "") ? params.tech : "", from: /^\d{4}-\d{2}-\d{2}$/.test(params.from || "") ? params.from : "", to: /^\d{4}-\d{2}-\d{2}$/.test(params.to || "") ? params.to : "", when: ["upcoming", "past_open"].includes(params.when) ? params.when : "" };
  const selected = new Set(); let technicians = [], loaded = [], total = 0, selMode = false;
  const list = h("div", { class: "gk-feed" }), more = h("div", { class: "gk-more" }), note = h("div", { class: "gk-note", hidden: true });
  const bar = h("div", { class: "gk-selbar", hidden: true });

  /* ───── شريط التوزيع العائم ───── */
  function drawBar() {
    bar.hidden = selected.size === 0; document.body.classList.toggle("gk-selecting", selected.size > 0);
    const eligible = loaded.filter(o => !NOT_ASSIGNABLE.includes(o.status)).map(o => o.id), all = eligible.length && eligible.every(id => selected.has(id));
    bar.replaceChildren(h("button", { class: "gk-selbar-x", type: "button", "aria-label": "إلغاء التحديد", onClick: clearSel }, gi("x", 20)), h("div", { class: "gk-selbar-count" }, h("b", null, fmtNum(selected.size)), h("small", null, "زيارة محددة")),
      h("button", { class: "gk-selbar-all", type: "button", onClick: () => { if (all) eligible.forEach(id => selected.delete(id)); else for (const id of eligible) { if (selected.size >= 100) { toast("الحد الأقصى 100 زيارة في التوزيع الواحد", "err"); break; } selected.add(id); } syncChecks(); drawBar(); } }, all ? "إلغاء الكل" : "تحديد الكل"),
      h("button", { class: "gk-selbar-go", type: "button", onClick: () => assignSheet([...selected]) }, gi("team", 20), "توزيع"));
  }
  function clearSel() { selected.clear(); selMode = false; syncChecks(); drawBar(); }
  function syncChecks() { list.querySelectorAll(".gk-order").forEach(el => { const on = selected.has(Number(el.dataset.id)); el.classList.toggle("sel", on); const c = el.querySelector(".gk-check input"); if (c) c.checked = on; }); list.classList.toggle("selmode", selected.size > 0 || selMode); }
  function toggleSel(id, on) {
    if (on && selected.size >= 100) { toast("الحد الأقصى 100 زيارة في التوزيع الواحد", "err"); return syncChecks(); }
    on ? selected.add(id) : selected.delete(id); buzz(6); syncChecks(); drawBar();
  }

  /* ───── ورقة التوزيع (فني + موعد) — تعمل لزيارة واحدة أو لعدة زيارات ───── */
  async function assignSheet(ids) {
    if (!technicians.length) technicians = await techs().catch(() => []);
    let pick = null; const date = h("input", { type: "date" }), err = errBox(), many = ids.length > 1;
    const rows = h("div", { class: "gk-pick" }, technicians.map(t => h("button", { class: "gk-pick-row", type: "button", onClick: e => { pick = t.id; rows.querySelectorAll(".gk-pick-row").forEach(r => r.classList.toggle("on", r === e.currentTarget)); buzz(6); } }, avatarMini(t), h("b", null, t.displayName), h("i", null, gi("check", 18)))));
    const go = h("button", { class: "gk-btn gold", type: "button", onClick: async () => {
      if (!pick) return showErr(err, "اختر الفني الذي ستُوزع عليه الزيارات");
      go.disabled = true; err.hidden = true;
      try {
        let msg;
        if (many) { const r = await api("POST", "/api/orders/assign-bulk", { orderIds: ids, technicianId: Number(pick), ...(date.value ? { scheduledFor: date.value } : {}) }); msg = `تم توزيع ${r.assigned} زيارة على ${r.technician}`; }
        else { await api("POST", `/api/orders/${ids[0]}/assign`, { technicianId: Number(pick), scheduledFor: date.value || null }); msg = "تم توزيع البلاغ"; }
        s.close(); selected.clear(); selMode = false; drawBar(); toast(msg); window.dispatchEvent(new Event("golden:badges")); reload();
      } catch (x) { showErr(err, x.message); go.disabled = false; }
    } }, gi("check", 20), many ? `توزيع ${fmtNum(ids.length)} زيارة` : "تأكيد التوزيع");
    const s = openSheet({ title: many ? `توزيع ${fmtNum(ids.length)} زيارة` : "توزيع على فني", subtitle: many ? "كل الزيارات المحددة تذهب لنفس الفني" : "اختر الفني", tall: true, body: [err, technicians.length ? rows : empty("لا يوجد فنيون", "أضف فنيين من المستخدمين", "team"), field("الموعد (اختياري)", date)], footer: go });
  }

  /* ───── بطاقة بلاغ ───── */
  function card(o) {
    const eligible = canWrite && !NOT_ASSIGNABLE.includes(o.status);
    let pressT; const inner = h("article", { class: "gk-order", "data-id": o.id, "data-st": o.status },
      eligible ? h("label", { class: "gk-check", onClick: e => e.stopPropagation() }, h("input", { type: "checkbox", "aria-label": `تحديد بلاغ ${orderNo(o)}`, onChange: e => toggleSel(o.id, e.currentTarget.checked) }), h("i")) : h("span", { class: "gk-check off" }),
      h("div", { class: "gk-order-main" },
        h("div", { class: "gk-order-top" }, h("b", null, o.customerName), o.isUrgent && pill("عاجل", "red"), statusPill(o.status, o.statusLabel)),
        h("div", { class: "gk-order-sub" }, h("span", null, `#${orderNo(o)}`), o.globalVisitNumber && h("span", { class: "gk-gv" }, `الأم: ${o.globalVisitNumber}`), h("span", null, [o.productType, o.applianceType].filter(Boolean).join(" · ") || "غير محدد"), h("span", null, o.visitType === "installation" ? "تركيب" : "صيانة")),
        o.address && h("div", { class: "gk-order-addr" }, gi("pin", 15), o.address),
        seenNote(o), h("div", { class: "gk-order-foot" }, o.technicianName ? h("span", { class: "gk-tech" }, gi("user", 14), o.technicianName) : h("span", { class: "gk-tech none" }, "غير موزّع"), h("span", { class: "gk-date" }, gi("clock", 14), shortDate(o.scheduledFor || o.createdAt)))));
    inner.addEventListener("click", () => { if (selected.size || selMode) { if (eligible) toggleSel(o.id, !selected.has(o.id)); } else openOrder(o.id, user, reload); });
    inner.addEventListener("touchstart", () => { if (!eligible) return; pressT = setTimeout(() => { selMode = true; toggleSel(o.id, true); buzz(18); }, 520); }, { passive: true });
    ["touchend", "touchmove", "touchcancel"].forEach(ev => inner.addEventListener(ev, () => clearTimeout(pressT), { passive: true }));
    const acts = []; const tel = o.phone1 || o.phone2, w = tel && wa(tel, `مرحبًا ${o.customerName}، معك مركز Golden للصيانة بخصوص البلاغ #${orderNo(o)}`);
    if (eligible) acts.push({ icon: "team", label: "توزيع", tone: "gold", run: () => assignSheet([o.id]) });
    if (tel) acts.push({ icon: "phone", label: "اتصال", tone: "green", run: () => { location.href = `tel:${tel}`; } });
    if (w) acts.push({ icon: "wa", label: "واتساب", tone: "wa", run: () => { location.href = w; } });
    if (canWrite) acts.push({ icon: "edit", label: "تعديل", tone: "blue", run: () => orderForm(o, reload, user) });
    if (user.role === "admin") acts.push({ icon: "trash", label: "حذف", tone: "red", run: async () => { if (await confirmSheet(`سيتم حذف البلاغ #${orderNo(o)} وكل زياراته نهائيًا.`, { okText: "حذف نهائي", danger: true })) { try { await api("DELETE", `/api/orders/${o.id}`); toast("تم حذف البلاغ"); reload(); } catch (e) { toast(e.message, "err"); } } } });
    const el = acts.length ? swipeRow(inner, acts) : inner; el.dataset.id = o.id; if (el !== inner) { el.classList.add("gk-order-wrap"); } return el;
  }

  function drawNote() {
    const parts = []; if (S.f) parts.push(SPECIAL[S.f]); if (S.technician) parts.push(`الفني: ${technicians.find(t => String(t.id) === S.technician)?.displayName || `#${S.technician}`}`);
    note.hidden = !parts.length; note.replaceChildren(...(parts.length ? [gi("filter", 16), h("span", null, parts.join(" · ")), h("button", { type: "button", onClick: () => { S.f = ""; S.technician = ""; S.offset = 0; if (location.hash.includes("?")) history.replaceState(null, "", "#/orders"); reload(); } }, "إلغاء")] : []));
  }
  async function fetchPage() {
    const qs = new URLSearchParams({ status: S.status, limit: S.limit, offset: S.offset, ...(S.search ? { search: S.search } : {}), ...(S.f ? { f: S.f } : {}), ...(S.technician ? { technician: S.technician } : {}), ...(S.from ? { from: S.from } : {}), ...(S.to ? { to: S.to } : {}), ...(S.when ? { when: S.when } : {}), ...(S.status === "all" && !S.search && !S.from && !S.to && !S.when ? { hideDone: "1" } : {}) });
    return api("GET", `/api/orders?${qs}`);
  }
  async function reload() {
    S.offset = 0; loaded = []; list.replaceChildren(skel(4, true)); more.replaceChildren(); drawNote();
    try { const r = await fetchPage(); total = r.total; loaded = r.items; draw(true); } catch (e) { list.replaceChildren(h("div", { class: "gk-err" }, e.message)); }
  }
  function draw(fresh) {
    if (!loaded.length) { list.replaceChildren(empty("لا توجد بلاغات مطابقة", S.search ? "جرّب كلمة بحث أخرى" : "أضف أول بلاغ بزر «بلاغ جديد»", "orders")); more.replaceChildren(); return; }
    list.replaceChildren(...loaded.map(card)); if (fresh) stagger(list); syncChecks();
    more.replaceChildren(loaded.length < total ? btn(`تحميل المزيد (${fmtNum(total - loaded.length)})`, "ghost", async e => { e.currentTarget.disabled = true; S.offset += S.limit; try { const r = await fetchPage(); loaded = loaded.concat(r.items); total = r.total; draw(false); } catch (x) { toast(x.message, "err"); } }) : h("small", { class: "gk-total" }, `${fmtNum(total)} بلاغ`));
  }



  const searchEl = searchBox("ابحث بالاسم أو الهاتف أو السيريال أو رقم البلاغ", v => { S.search = v; reload(); });
  const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const activeDate = () => S.when || (S.from && S.from === S.to && S.from === today() ? "today" : (!S.from && !S.to ? "" : "custom"));
  const setDates = (from, to, when = "") => { S.from = from; S.to = to; S.when = when; paintDates(); reload(); };
  const dateBox = h("div", { class: "gk-chips date" });
  function rangeSheet() { const f = h("input", { type: "date", value: S.from }), t = h("input", { type: "date", value: S.to }); const sh = openSheet({ title: "نطاق التاريخ", subtitle: "حسب موعد الزيارة أو تاريخ إنشاء البلاغ", body: h("div", { class: "gk-form" }, field("من", f), field("إلى", t)), footer: [btn("مسح", "ghost", () => { sh.close(); setDates("", ""); }), btn("تطبيق", "gold", () => { sh.close(); setDates(f.value, t.value); }, "check")] }); }
  function paintDates() { const a = activeDate(); dateBox.replaceChildren(gi("clock", 17), ...[["", "كل التواريخ", () => setDates("", "")], ["today", "اليوم", () => setDates(today(), today())], ["past_open", "قديمة مفتوحة", () => setDates("", "", "past_open")], ["upcoming", "قادمة", () => setDates("", "", "upcoming")], ["custom", a === "custom" ? `${S.from || "…"} ← ${S.to || "…"}` : "نطاق…", rangeSheet]].map(([k, l, fn]) => h("button", { type: "button", class: `gk-chip sm ${a === k ? "on" : ""}`, onClick: fn }, l))); }
  paintDates();
  const statusChips = chips([...FILTERS, ["unopened", "لم تصل للفني"]], S.f === "unopened" ? "unopened" : S.status, v => { if (v === "unopened") { S.status = "all"; S.f = "unopened"; } else { S.status = v; if (S.f === "unopened") S.f = ""; } reload(); });
  root.replaceChildren(page(h("div", { class: "gk-sticky" }, searchEl, statusChips, dateBox), note, h("div", { class: "gk-hint" }, gi("info", 15), "المنتهية تبقى حتى نهاية اليوم ثم تنتقل للأرشيف · ", canWrite ? "حرّك البطاقة جانبيًا للاتصال أو التوزيع · اضغط مطولًا أو علّم المربع لتوزيع عدة زيارات دفعة واحدة" : "اضغط على البطاقة لعرض التفاصيل"), list, more),
    bar, canWrite && fab("بلاغ جديد", "plus", () => orderForm(null, reload, user)), canWrite && h("button", { class: "gk-mini-fab", type: "button", "aria-label": "استيراد ملف", onClick: () => openImport(reload) }, gi("upload", 22)));
  if (canWrite) techs().then(l => { technicians = l; drawNote(); }).catch(() => {});
  await reload();
  const cleanup = new MutationObserver(() => { if (!document.body.contains(list)) { document.body.classList.remove("gk-selecting"); cleanup.disconnect(); } }); cleanup.observe(document.body, { childList: true, subtree: true });
}

/* ───── تفاصيل البلاغ (ورقة سفلية بخط زمني) ───── */
/* ───── بلاغ جديد / تعديل بلاغ ───── */
const DONE_ST = ["completed", "cancelled", "pending_followup", "not_completed"];
export function seenNote(o) {
  if (!o.assignedTo || DONE_ST.includes(o.status)) return null;
  return o.openedAt ? h("span", { class: "gk-seen ok" }, gi("check", 14), `وصلت للفني · ${shortTime(o.openedAt)}`) : h("span", { class: "gk-seen no" }, gi("eye", 14), "لم تصل للفني بعد");
}
export function orderForm(ex = null, done, user) {
  if (ex && !ex.id) ex = null;
    const f = {}; const inp = (k, a = {}) => (f[k] = h("input", { ...a }));
  inp("customerName", { placeholder: "الاسم الكامل", autocomplete: "off" }); inp("phone1", { type: "tel", inputmode: "tel", placeholder: "01xxxxxxxxx" }); inp("phone2", { type: "tel", inputmode: "tel" }); inp("email", { type: "email" }); inp("address"); inp("locationUrl", { placeholder: "https://maps.google.com/…" }); inp("serialNumber"); inp("globalVisitNumber", { placeholder: "رقم مسلسل الشركة الأم" }); inp("scheduledFor", { type: "date" }); inp("externalId");
  f.productType = h("select", null, h("option", { value: "" }, "اختر…"), PRODUCT_TYPES.map(t => h("option", { value: t }, t))); f.applianceType = applianceSelect(f.productType, ex?.applianceType, ["admin"].includes(user?.role)); f.reportedFault = faultSelect(() => deviceKeyOf(f.productType.value, f.applianceType.value), ex?.reportedFault, ["admin"].includes(user?.role), [f.productType, f.applianceType]); f.visitType = h("select", null, h("option", { value: "maintenance" }, "صيانة"), h("option", { value: "installation" }, "تركيب"));
  f.brand = h("select", null, h("option", { value: "" }, "اختر الماركة…")); f.model = h("select", null, h("option", { value: "" }, "اختر الموديل…")); f.notes = h("textarea", { placeholder: "أي تفاصيل تفيد الفني" });
  loadCatalog().then(c => { c.forEach(b => f.brand.append(h("option", { value: b.name }, b.name))); if (ex) { if (ex.brand && ![...f.brand.options].some(o => o.value === ex.brand)) f.brand.append(h("option", { value: ex.brand }, ex.brand)); f.brand.value = ex.brand || ""; f.brand.dispatchEvent(new Event("change")); if (ex.model && ![...f.model.options].some(o => o.value === ex.model)) f.model.append(h("option", { value: ex.model }, ex.model)); f.model.value = ex.model || ""; } }).catch(() => {});
  if (ex) for (const k of Object.keys(f)) if (k !== "brand" && k !== "model") f[k].value = ex[k] ?? "";
  f.brand.addEventListener("change", () => { f.model.replaceChildren(h("option", { value: "" }, "اختر الموديل…")); catalog?.find(x => x.name === f.brand.value)?.models.forEach(x => f.model.append(h("option", { value: x.name }, x.name))); });
  const err = errBox(), dup = h("div");
  const extras = orderFormExtras(f, !ex);
    const save = async (confirmDuplicates = false) => {
    err.hidden = true; const body = Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value])); if (confirmDuplicates) body.confirmDuplicates = true;
    Object.values(f).forEach(el => el.classList.remove("invalid")); if (!body.customerName.trim()) { f.customerName.classList.add("invalid"); return showErr(err, "اسم العميل مطلوب"); }
    go.disabled = true;
    try {
      const r = ex ? await api("PATCH", `/api/orders/${ex.id}`, body) : await api("POST", "/api/orders", body);
        if (!ex && !r.needsConfirmation) await extras.after(r);
      if (r.needsConfirmation) { dup.replaceChildren(h("div", { class: "gk-dup" }, h("h4", null, "يوجد بلاغات مشابهة، راجعها قبل الحفظ"), r.duplicates.map(x => h("div", null, h("b", null, `#${orderNo(x)} ${x.customerName}`), h("small", null, `${x.statusLabel} · تطابق: ${x.reasons.join(" + ")}`))), btn("حفظ كبلاغ جديد رغم ذلك", "gold", () => save(true)))); go.disabled = false; return; }
      toast(ex ? "تم حفظ التعديلات" : `تم إنشاء البلاغ #${orderNo(r)}`); s.close(); done?.(); window.dispatchEvent(new Event("golden:badges"));
    } catch (e) { showErr(err, e.message); go.disabled = false; }
  };
  const go = btn(ex ? "حفظ التعديلات" : "حفظ البلاغ", "gold", () => save(), "check");
  const s = openSheet({ title: ex ? `تعديل البلاغ #${orderNo(ex)}` : "بلاغ جديد", subtitle: ex ? "عدّل البيانات الخاطئة بدل الحذف وإعادة الرفع" : "إضافة يدوية", tall: true, footer: go, body: [err, h("div", { class: "gk-form" }, field("اسم العميل *", f.customerName), field("الهاتف *", f.phone1), field("هاتف آخر", f.phone2), field("البريد الإلكتروني", f.email), field("نوع المنتج", f.productType), field("نوع الجهاز المنزلي", f.applianceType), field("وصف العطل", f.reportedFault), field("نوع الزيارة", f.visitType), field("الماركة", f.brand), field("الموديل", f.model), field("السيريال", f.serialNumber), field("رقم مسلسل الشركة الأم", f.globalVisitNumber), field("الموعد المطلوب", f.scheduledFor), field("العنوان", f.address), field("رابط الموقع", f.locationUrl), field("رقم خارجي (اختياري)", f.externalId), field("ملاحظات", f.notes)), dup] });
  setTimeout(() => f.customerName.focus(), 400);
}

export async function openOrder(id, user, load) {
  const canAssign = hasPerm(user, "orders_manage");
  const s = openSheet({ title: "تفاصيل البلاغ", subtitle: "جارٍ التحميل…", tall: true, body: skel(3, true) });
  try {
    const { order: o, visits, timeline, history } = await api("GET", `/api/orders/${id}`);
    s.box.querySelector(".gk-sheet-head small").textContent = `#${orderNo(o)}`;
    const w = wa(o.phone1, `مرحبًا ${o.customerName}، معك مركز Golden للصيانة بخصوص طلبك رقم ${orderNo(o)}.`);
    const act = (ico, label, href, tone) => h("a", { class: `gk-act ${tone}`, href, ...(href.startsWith("http") ? { target: "_blank", rel: "noopener" } : {}) }, gi(ico, 22), h("span", null, label));
    const body = [
      h("div", { class: "gk-hero-order" }, h("div", null, h("h2", null, o.customerName), h("small", null, [o.productType, o.applianceType, [o.brand, o.model].filter(Boolean).join(" ")].filter(Boolean).join(" · ") || "—")), statusPill(o.status, o.statusLabel)), seenNote(o),
      h("div", { class: "gk-acts" }, o.phone1 && act("phone", "اتصال", `tel:${o.phone1}`, "green"), o.phone2 && act("phone", "الاحتياطي", `tel:${o.phone2}`, "green"), w && act("wa", "واتساب", w, "wa"), o.locationUrl && act("pin", "الموقع", o.locationUrl, "blue")),
      group("البيانات", h("div", { class: "gk-kvs" }, kv("رقم البلاغ", o.orderNumber ?? o.id), kv("رقم الشركة الأم", o.globalVisitNumber), kv("نوع الزيارة", o.visitType === "installation" ? "تركيب" : "صيانة"), kv("الموعد", shortDate(o.scheduledFor)), kv("السيريال", o.serialNumber), kv("الفني", o.technicianName), kv("البريد", o.email), kv("العنوان", o.address), o.notes && kv("ملاحظات", o.notes))),
      hasPerm(user, "orders_manage") && btn("تعديل بيانات البلاغ", "block", () => { s.close(); orderForm(o, load, user); }, "edit"),
      canAssign && !NOT_ASSIGNABLE.includes(o.status) && btn(o.assignedTo ? "إعادة التوزيع" : "توزيع على فني", "gold block", async () => { const t = await techs(); s.close(); assign1(o, t, load); }, "team"),
      orderOpsPanel(o, user, () => { s.close(); load(); openOrder(id, user, load); }),
      history.length > 0 && group("بلاغات مرتبطة", ...history.map(x => row({ title: `#${orderNo(x)} ${x.customerName}`, sub: `${x.statusLabel} · ${x.reasons.join(" + ")}` }))),
      h("h4", { class: "gk-h" }, `سجل الزيارات (${fmtNum(visits.length)})`),
      ...(visits.length ? visits.map(v => visitCard(v, user, o, load)) : [h("p", { class: "gk-muted" }, "لا توجد زيارات مسجلة بعد.")]),
      h("h4", { class: "gk-h" }, "الخط الزمني"), h("div", { class: "gk-tl" }, timeline.map(t => h("div", { class: "gk-tl-i" }, h("i"), h("div", null, h("b", null, EVENT_LABELS[t.type] || t.type), t.details && h("small", null, t.details), h("small", null, `${t.actor ? t.actor + " · " : ""}${shortTime(t.created_at)}`))))),
      user.role === "admin" && btn("حذف البلاغ", "danger block", async () => { if (await confirmSheet(`سيتم حذف البلاغ #${o.orderNumber ?? id} وكل زياراته نهائيًا.`, { okText: "حذف نهائي", danger: true })) { await api("DELETE", `/api/orders/${id}`); toast("تم حذف البلاغ"); s.close(); load?.(); } }, "trash"),
    ];
    s.body.replaceChildren(...body.filter(Boolean)); stagger(s.body);
  } catch (e) { s.body.replaceChildren(h("div", { class: "gk-err" }, e.message)); }
}
function assign1(o, technicians, load) {
  let pick = o.assignedTo || null; const date = h("input", { type: "date", value: o.scheduledFor || "" });
  const rows = h("div", { class: "gk-pick" }, technicians.map(t => h("button", { class: `gk-pick-row ${t.id === pick ? "on" : ""}`, type: "button", onClick: e => { pick = t.id; rows.querySelectorAll(".gk-pick-row").forEach(r => r.classList.toggle("on", r === e.currentTarget)); } }, avatarMini(t), h("b", null, t.displayName), h("i", null, gi("check", 18)))));
  const go = btn("تأكيد التوزيع", "gold", async () => { if (!pick) return toast("اختر الفني أولاً", "err"); go.disabled = true; try { await api("POST", `/api/orders/${o.id}/assign`, { technicianId: Number(pick), scheduledFor: date.value || null }); toast("تم توزيع البلاغ"); s.close(); load?.(); window.dispatchEvent(new Event("golden:badges")); } catch (x) { toast(x.message, "err"); go.disabled = false; } }, "check");
  const s = openSheet({ title: o.assignedTo ? "إعادة التوزيع" : "توزيع على فني", subtitle: `#${orderNo(o)} · ${o.customerName}`, tall: true, body: [rows, field("الموعد", date)], footer: go });
}
function visitCard(v, user, o, load) {
  const closed = ["completed", "pending_followup", "not_completed", "cancelled", "reopened"].includes(v.status), canFeedback = hasPerm(user, "followup"), canComplain = hasPerm(user, "complaint_create");
  return h("article", { class: "gk-visit" }, h("div", { class: "gk-visit-top" }, h("div", null, statusPill(v.status, v.statusLabel), v.isRepeat && pill("مكررة", "red")), h("small", null, `${v.technicianName} · ${shortTime(v.submittedAt)}`)),
    h("p", null, v.report || v.postponeReason || "بدون تقرير"), v.globalVisitNumber && h("small", { class: "gk-muted" }, `رقم الزيارة في الشركة الأم: ${v.globalVisitNumber}`), deviceDates(v, user, load), v.customerSignatureAbsent && h("small", { class: "gk-muted" }, `لم يوقّع العميل: ${v.customerSignatureReason || "—"}`),
    v.parts.length > 0 && h("small", { class: "gk-muted" }, "القطع: " + v.parts.map(p => `${p.itemName} ×${p.qty}`).join("، ")),
    v.files.length > 0 && gkFiles(v.files),
    closed && h("div", { class: "gk-visit-acts" }, btn("الفاتورة", "sm", () => openInvoice(v.id)), canFeedback && ["completed", "pending_followup"].includes(v.status) && btn("رابط التقييم", "sm", () => openFeedbackLink(v.id)), canComplain && v.status !== "reopened" && btn("شكوى", "sm", () => openComplaintForm(o.id, undefined, o.orderNumber, v.id))),
    v.comments.map(c => h("div", { class: "gk-note-c" }, c.body, h("small", null, `${c.author} · ${shortTime(c.created_at)}`))));
}
