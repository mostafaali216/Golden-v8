import { applyAccent } from "../signature.js";
import { h, icon, api, toast, modal, field, fmtDate, fmtMoney, waLink, downloadApi } from "../ui.js";

export const COMPLAINT_CATS = { technician_conduct: "سلوك الفني", issue_unresolved: "العطل لم يُحل", customer_request: "طلب من العميل", other: "أخرى" };
export const COMPLAINT_STATUS = { open: "مفتوحة", in_progress: "قيد المعالجة", resolved: "تم الحل", closed: "مغلقة" };
export const PRIORITY = { critical: "حرجة", high: "عالية", normal: "عادية" };

/** فاتورة الزيارة: عرض، طباعة، إرسال واتساب */
export async function openInvoice(visitId) {
  const m = modal({ title: "فاتورة الزيارة", body: h("div", { class: "boot" }, h("span", { class: "spinner" })) });
  try {
    const i = await api("GET", `/api/visits/${visitId}/invoice`);
    const log = ch => api("POST", `/api/visits/${visitId}/invoice-log`, { channel: ch }).catch(() => {});
    const rows = (i.parts || []).map(p => h("tr", null, h("td", null, p.itemName), h("td", { class: "num" }, p.qty), h("td", { class: "num" }, fmtMoney(p.unitPrice)), h("td", { class: "num" }, fmtMoney(p.qty * p.unitPrice))));
    const sheet = h("div", { class: "invoice" },
      h("div", { class: "inv-head" }, h("img", { src: i.brandId ? `/api/brands/${i.brandId}/logo` : "/logo.webp", alt: "logo", class: "brand-logo" }), h("div", null, h("h3", null, "فاتورة صيانة"), h("small", { class: "num", style: "display:block" }, i.number), h("small", { style: "display:block" }, fmtDate(i.date)))),
      h("div", { class: "kv" }, h("div", null, h("small", null, "العميل"), h("b", null, i.customerName)), h("div", null, h("small", null, "الهاتف"), h("b", { class: "num" }, i.phone || "—")),
        h("div", { class: "wide" }, h("small", null, "العنوان"), h("b", null, i.address || "—")), h("div", null, h("small", null, "الجهاز"), h("b", null, [i.productType, i.applianceType, i.device].filter(Boolean).join(" · ") || "—")),
        h("div", null, h("small", null, "الفني"), h("b", null, i.technician)), h("div", { class: "wide" }, h("small", null, "السيريال"), h("b", { class: "num" }, i.serial || "—"))),
      i.report && h("p", { class: "inv-report" }, h("b", null, "تقرير الفني: "), i.report),
      rows.length > 0 && h("table", { class: "tbl" }, h("thead", null, h("tr", null, ["القطعة", "الكمية", "السعر", "الإجمالي"].map(t => h("th", null, t)))), h("tbody", null, rows)),
      h("div", { class: "inv-total" }, h("span", null, "إجمالي المبلغ المستحق"), h("strong", { class: "num" }, `${fmtMoney(i.total)} جنيه`)),
      h("p", { class: "muted", style: "text-align:center;margin:14px 0 0" }, "شكرًا لثقتكم في Golden Maintenance Center"));
    const text = `فاتورة رقم ${i.number}\nالعميل: ${i.customerName}\nالإجمالي: ${fmtMoney(i.total)} جنيه\nشكرًا لثقتكم في Golden Maintenance Center`;
    const wa = waLink(i.phone, text);
    applyAccent(sheet, i.brandColor);
    m.body.replaceChildren(sheet, h("div", { class: "actions no-print", style: "margin-top:16px" },
      h("button", { class: "btn gold", onClick: () => { log("print"); window.print(); } }, "طباعة"),
      wa && h("a", { class: "btn", href: wa, target: "_blank", rel: "noopener", onClick: () => log("whatsapp") }, "إرسال واتساب"),
      i.email && h("a", { class: "btn", href: `mailto:${i.email}?subject=${encodeURIComponent("فاتورة " + i.number)}&body=${encodeURIComponent(text)}`, onClick: () => log("email") }, "إرسال بريد")));
  } catch (e) { m.body.replaceChildren(h("div", { class: "form-error" }, e.message)); }
}

/** رابط تقييم العميل للزيارة */
export async function openFeedbackLink(visitId) {
  const m = modal({ title: "تقييم العميل", body: h("div", { class: "boot" }, h("span", { class: "spinner" })) });
  try {
    const r = await api("GET", `/api/visits/${visitId}/feedback-link`), url = location.origin + r.path;
    const copy = h("button", { class: "btn gold", onClick: async () => { try { await navigator.clipboard.writeText(url); toast("تم نسخ الرابط"); } catch { input.select(); toast("حدّد الرابط وانسخه يدويًا", "err"); } } }, "نسخ الرابط");
    const input = h("input", { readonly: true, value: url, "aria-label": "رابط التقييم", onClick: e => e.target.select() });
    m.body.replaceChildren(h("p", { class: "muted" }, "أرسل هذا الرابط للعميل ليقيّم الزيارة من 1 إلى 5 دون تسجيل دخول. التقييمات المنخفضة (1–2) تُنشئ شكوى تلقائيًا."), h("div", { class: "form-grid" }, field("الرابط", input, { wide: true })), h("div", { class: "actions", style: "margin-top:12px" }, copy),
      r.rating != null && h("div", { class: "sect" }, h("h3", null, "تقييم العميل"), h("b", { class: "num" }, `${r.rating} / 5`), r.feedback && h("p", null, r.feedback)));
  } catch (e) { m.body.replaceChildren(h("div", { class: "form-error" }, e.message)); }
}

/** نموذج تسجيل شكوى على بلاغ */
export function openComplaintForm(orderId, done, orderNumber = orderId, visitId = null) {
  const cat = h("select", null, Object.entries(COMPLAINT_CATS).map(([v, l]) => h("option", { value: v }, l)));
  const pri = h("select", null, Object.entries(PRIORITY).reverse().map(([v, l]) => h("option", { value: v, selected: v === "normal" }, l)));
  const desc = h("textarea", { placeholder: "اشرح الشكوى بالتفصيل" }), date = h("input", { type: "date" }), nv = h("input", { type: "checkbox" }), err = h("div", { class: "form-error", hidden: true });
  const m = modal({ title: "تسجيل شكوى", subtitle: `بلاغ #${orderNumber}${visitId ? ` · الزيارة GLD-${String(visitId).padStart(6, "0")}` : ""}`, body: h("div", null, err, h("p", { class: "muted" }, "سيتم ربط الشكوى بالزيارة المحددة أعلاه."), h("div", { class: "form-grid" }, field("النوع", cat), field("الأولوية", pri), field("الوصف", desc, { wide: true }), field("موعد المتابعة", date), h("label", { class: "check", style: "align-self:end" }, nv, "تحتاج زيارة جديدة"))),
    footer: [h("button", { class: "btn ghost", onClick: () => m.close() }, "إلغاء"), h("button", { class: "btn gold", onClick: async e => { err.hidden = true; e.currentTarget.disabled = true; try { await api("POST", "/api/complaints", { orderId, visitId: visitId || undefined, category: cat.value, priority: pri.value, description: desc.value, followUpDate: date.value || undefined, needsNewVisit: nv.checked }); toast("تم تسجيل الشكوى"); m.close(); done?.(); } catch (x) { err.textContent = x.message; err.hidden = false; e.currentTarget.disabled = false; } } }, "تسجيل")] });
}

/* ───── استيراد البلاغات من ملف CSV ───── */
const HEAD_MAP = {
  customerName: ["customername", "اسم العميل", "العميل", "الاسم", "name"], phone1: ["phone1", "phone", "الهاتف", "الموبايل", "رقم الهاتف", "التليفون", "موبايل"], phone2: ["phone2", "هاتف آخر", "هاتف اخر", "رقم آخر"],
  email: ["email", "البريد", "البريد الإلكتروني"], address: ["address", "العنوان"], locationUrl: ["locationurl", "الموقع", "رابط الموقع"], productType: ["producttype", "نوع المنتج", "المنتج"], applianceType: ["appliancetype", "نوع الجهاز المنزلي", "نوع الجهاز"], reportedFault: ["reportedfault", "وصف العطل", "العطل", "العطل المبدئي"], visitType: ["visittype", "نوع الزيارة"],
  brand: ["brand", "الماركة"], model: ["model", "الموديل"], serialNumber: ["serialnumber", "serial", "السيريال", "الرقم التسلسلي"], globalVisitNumber: ["globalvisitnumber", "رقم مسلسل الشركة الأم", "رقم مسلسل الشركة الام", "مسلسل الشركة الأم", "مسلسل الشركة الام", "رقم الشركة الأم", "رقم الشركة الام"], scheduledFor: ["scheduledfor", "الموعد", "تاريخ الموعد"], notes: ["notes", "ملاحظات"], externalId: ["externalid", "رقم خارجي", "رقم الطلب", "id"],
};
export function parseCsv(text) {
  text = text.replace(/^﻿/, ""); const first = text.split(/\r?\n/, 1)[0] || "", delim = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ";" : (first.includes("\t") ? "\t" : ",");
  const rows = []; let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true; else if (c === delim) { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cur); cur = ""; if (row.some(x => x.trim())) rows.push(row); row = []; }
    else cur += c;
  }
  row.push(cur); if (row.some(x => x.trim())) rows.push(row);
  return rows;
}
/* قراءة ملف Excel (.xlsx) داخل المتصفح بدون مكتبات: الملف أرشيف ZIP من ملفات XML */
async function inflateRaw(bytes) { const st = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw")); return new Uint8Array(await new Response(st).arrayBuffer()); }
async function unzip(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf); let e = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error("الملف ليس Excel (.xlsx) صالحًا");
  const n = dv.getUint16(e + 10, true), files = {}; let p = dv.getUint32(e + 16, true);
  for (let i = 0; i < n; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl)); p += 46 + nl + el + cl;
    if (!/^xl\/(sharedStrings\.xml|worksheets\/sheet\d+\.xml|workbook\.xml)$/.test(name)) continue;
    const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true), data = u8.subarray(start, start + size);
    files[name] = new TextDecoder().decode(method === 0 ? data : await inflateRaw(data));
  }
  return files;
}
const colIndex = ref => { let n = 0; for (const ch of ref.replace(/[^A-Z]/gi, "").toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
export async function readXlsx(file) {
  const files = await unzip(await file.arrayBuffer()), sheetName = Object.keys(files).filter(k => /worksheets\/sheet\d+/.test(k)).sort((a, b) => parseInt(a.match(/\d+/)[0]) - parseInt(b.match(/\d+/)[0]))[0];
  if (!sheetName) throw new Error("لم أجد ورقة بيانات داخل الملف");
  const xml = t => new DOMParser().parseFromString(t, "application/xml");
  const shared = files["xl/sharedStrings.xml"] ? [...xml(files["xl/sharedStrings.xml"]).getElementsByTagName("si")].map(si => [...si.getElementsByTagName("t")].map(t => t.textContent).join("")) : [];
  const rows = [];
  for (const r of xml(files[sheetName]).getElementsByTagName("row")) {
    const row = [];
    for (const c of r.getElementsByTagName("c")) {
      const t = c.getAttribute("t"), v = c.getElementsByTagName("v")[0]?.textContent ?? "", idx = colIndex(c.getAttribute("r") || "A1");
      row[idx] = t === "s" ? (shared[Number(v)] ?? "") : t === "inlineStr" ? [...c.getElementsByTagName("t")].map(x => x.textContent).join("") : t === "b" ? (v === "1" ? "نعم" : "لا") : v;
    }
    for (let i = 0; i < row.length; i++) if (row[i] === undefined) row[i] = "";
    if (row.some(x => String(x).trim())) rows.push(row);
  }
  return rows;
}
const excelDate = v => /^\d{5}(\.\d+)?$/.test(v) ? new Date(Math.round((Number(v) - 25569) * 864e5)).toISOString().slice(0, 10) : v;
export function openImport(done) {
  const err = h("div", { class: "form-error", hidden: true }), info = h("div"), file = h("input", { type: "file", accept: ".xlsx,.csv,text/csv" });
  let rows = [];
  const tpl = async () => { try { await downloadApi("/api/templates/orders.xlsx", "golden-orders-template.xlsx"); } catch (x) { toast(x.message, "err"); } };
  const go = h("button", { class: "btn gold", disabled: true }, "استيراد");
  file.addEventListener("change", async () => {
    err.hidden = true; rows = []; go.disabled = true; info.replaceChildren(); const f = file.files[0]; if (!f) return;
    if (f.size > 5e6) { err.textContent = "الملف كبير (الحد 5 ميجا). قسّمه على أكثر من ملف."; err.hidden = false; return; }
    let t; try { t = /\.xlsx$/i.test(f.name) ? await readXlsx(f) : /\.xls$/i.test(f.name) ? (() => { throw new Error("صيغة .xls القديمة غير مدعومة. احفظ الملف في Excel بصيغة .xlsx ثم ارفعه."); })() : parseCsv(await f.text()); } catch (x) { err.textContent = x.message; err.hidden = false; return; }
     if (t.length < 2) { err.textContent = "الملف فارغ أو بلا رؤوس أعمدة"; err.hidden = false; return; }
    const norm = s => String(s).trim().toLowerCase(), idx = {}; t[0].forEach((c, i) => { for (const [k, names] of Object.entries(HEAD_MAP)) if (names.includes(norm(c)) && !(k in idx)) idx[k] = i; });
    if (!("customerName" in idx)) { err.textContent = "لم أجد عمود «اسم العميل». استخدم القالب الجاهز."; err.hidden = false; return; }
    const VT = v => /تركيب|install/i.test(v) ? "installation" : "maintenance";
    rows = t.slice(1).map(r => { const o = {}; for (const [k, i] of Object.entries(idx)) o[k] = (r[i] || "").trim(); if (o.visitType) o.visitType = VT(o.visitType); if (o.scheduledFor) o.scheduledFor = excelDate(o.scheduledFor); for (const k of ["phone1", "phone2"]) if (/^1\d{9}$/.test(o[k] || "")) o[k] = "0" + o[k]; return o; }).filter(o => o.customerName || o.phone1);
    info.replaceChildren(h("p", null, h("b", { class: "num" }, rows.length), " صفًا جاهزًا للاستيراد. الأعمدة المعروفة: ", Object.keys(idx).length), h("small", { class: "muted" }, "البلاغات المفتوحة المكررة لنفس العميل أو الرقم الخارجي تُتخطى تلقائيًا."));
    go.disabled = !rows.length;
  });
  const m = modal({ title: "استيراد بلاغات من ملف", subtitle: "Excel / CSV", body: h("div", null, err, h("p", { class: "muted" }, "ارفع ملف Excel (.xlsx) أو CSV. الصف الأول لازم يكون عناوين الأعمدة (اسم العميل، الهاتف، العنوان…)."), h("div", { class: "actions", style: "margin-bottom:12px" }, h("button", { class: "btn sm", onClick: tpl }, "تنزيل القالب")), field("اختر الملف", file), info),
    footer: [h("button", { class: "btn ghost", onClick: () => m.close() }, "إغلاق"), go] });
  go.addEventListener("click", async () => {
    go.disabled = true; let created = 0, skipped = 0, errors = 0;
    try { for (let i = 0; i < rows.length; i += 500) { const r = await api("POST", "/api/orders/import", { rows: rows.slice(i, i + 500) }); created += r.created; skipped += r.skipped; errors += r.errorCount; } }
    catch (x) { err.textContent = x.message; err.hidden = false; }
    info.replaceChildren(h("div", { class: "kv" }, h("div", null, h("small", null, "أُضيف"), h("b", { class: "num" }, created)), h("div", null, h("small", null, "تخطّي (مكرر)"), h("b", { class: "num" }, skipped)), h("div", null, h("small", null, "أخطاء"), h("b", { class: "num" }, errors)))); toast(`تم استيراد ${created} بلاغ`); done?.();
  });
}
