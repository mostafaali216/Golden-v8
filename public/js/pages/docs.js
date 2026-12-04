import { h, api, modal, toast, field, empty, pageHead, tabs, fmtMoney, fmtNum, confirmBox, saveBlob, hasPerm, icon } from "../ui.js";
import { renderVisitForm } from "../visitform.js";
import { openSignaturePad } from "../signature.js";

const DST = { draft: ["مسودة", "gray"], sent: ["مُرسل", "blue"], approved: ["معتمد", "green"], rejected: ["مرفوض", "red"], cancelled: ["ملغي", "gray"] };
const dataToBlob = u => { const [m, b] = u.split(","), bin = atob(b), a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new Blob([a], { type: m.match(/:(.*?);/)[1] }); };
const mon = () => new Date().toISOString().slice(0, 8) + "01", today = () => new Date().toISOString().slice(0, 10);

async function renderDoc(d) {
  return renderVisitForm({ title: d.type === "quote" ? "عرض سعر" : "فاتورة", number: d.number, dateText: new Date(d.createdAt.replace(" ", "T") + "Z").toLocaleDateString("ar-EG"),
    sections: [{ title: "بيانات العميل", rows: [["العميل", d.customerName], ["الهاتف", d.phone || "—"], ...(d.type === "invoice" ? [["المدفوع", `${fmtMoney(d.paid)} جنيه`], ["المتبقي", `${fmtMoney(d.remaining)} جنيه`]] : [["الحالة", DST[d.status][0]]])] }],
    report: d.notes || "—", partsTitle: "البنود", totalLabel: d.discount ? `الإجمالي بعد خصم ${fmtMoney(d.discount)}` : "الإجمالي", charge: d.total,
    parts: d.items.map(i => ({ name: i.name, right: `${i.qty} × ${fmtMoney(i.price)} = ${fmtMoney(i.qty * i.price)}` })), signatureData: d.signature || null, absentReason: d.signature ? null : (d.type === "quote" && d.status !== "approved" ? "بانتظار اعتماد العميل" : null) });
}
async function shareDoc(d) { try { const png = await renderDoc(d); await saveBlob(dataToBlob(png), `${d.number}.png`); } catch (e) { toast(e.message, "err"); } }

/** نافذة إنشاء مستند. order: بلاغ اختياري لملء البيانات */
export async function docEditor({ type = "quote", order = null, done } = {}) {
  const price = (await api("GET", "/api/price-items").catch(() => ({ items: [] }))).items;
  let items = [{ name: "", qty: 1, price: 0 }];
  const name = h("input", { value: order?.customerName || "", placeholder: "اسم العميل" }), phone = h("input", { value: order?.phone1 || order?.phone || "", dir: "ltr" }), disc = h("input", { type: "number", min: 0, value: 0 }), notes = h("textarea", { rows: 2, placeholder: "ملاحظات/شروط" }), box = h("div", { class: "doc-items" }), tot = h("b"), err = h("p", { class: "form-error" });
  const paint = () => {
    box.replaceChildren(...items.map((it, i) => { const n = h("input", { value: it.name, placeholder: "البند" }), qy = h("input", { type: "number", min: 1, value: it.qty, class: "doc-q" }), pr = h("input", { type: "number", min: 0, value: it.price, class: "doc-p" });
      n.oninput = () => { it.name = n.value; }; qy.oninput = () => { it.qty = Number(qy.value); sum(); }; pr.oninput = () => { it.price = Number(pr.value); sum(); };
      return h("div", { class: "doc-row" }, n, qy, pr, h("button", { class: "btn small danger", type: "button", onClick: () => { items.splice(i, 1); if (!items.length) items.push({ name: "", qty: 1, price: 0 }); paint(); } }, "×")); })); sum();
  };
  const sum = () => { tot.textContent = `${fmtMoney(Math.max(0, items.reduce((s, i) => s + (i.qty || 0) * (i.price || 0), 0) - Number(disc.value || 0)))} جنيه`; };
  disc.oninput = sum;
  const pick = h("select", null, h("option", { value: "" }, "إضافة من قائمة الأسعار…"), price.map(p => h("option", { value: p.id }, `${p.name} — ${fmtMoney(p.price)}`)));
  pick.addEventListener("change", () => { const p = price.find(x => String(x.id) === pick.value); if (p) { if (items.length === 1 && !items[0].name) items = []; items.push({ name: p.name, qty: 1, price: p.price }); paint(); } pick.value = ""; });
  paint();
  const m = modal({ title: type === "quote" ? "عرض سعر جديد" : "فاتورة جديدة", wide: true, body: h("div", null, err, h("div", { class: "form-grid" }, field("العميل", name), field("الهاتف", phone)), pick, box, h("button", { class: "btn small", type: "button", onClick: () => { items.push({ name: "", qty: 1, price: 0 }); paint(); } }, icon("plus", 14), " بند"), h("div", { class: "form-grid" }, field("خصم", disc), field("ملاحظات", notes)), h("p", null, "الإجمالي: ", tot)),
    footer: [h("button", { class: "btn gold", type: "button", onClick: async e => { const b = e.currentTarget; b.disabled = true; err.textContent = ""; try { const r = await api("POST", "/api/documents", { docType: type, orderId: order?.id, customerName: name.value, phone: phone.value, items: items.filter(i => i.name.trim()), discount: Number(disc.value || 0), notes: notes.value }); m.close(); toast("تم الإنشاء"); done?.(r.id); } catch (ex) { err.textContent = ex.message; } b.disabled = false; } }, "حفظ")] });
}
export async function docView(id, user, done) {
  const d = await api("GET", `/api/documents/${id}`), fin = hasPerm(user, "finance_manage"), reload = () => { m.close(); docView(id, user, done); done?.(); };
  const act = [h("button", { class: "btn", type: "button", onClick: () => shareDoc(d) }, "حفظ/مشاركة صورة")];
  if (d.type === "quote" && ["draft", "sent"].includes(d.status)) act.push(h("button", { class: "btn gold", type: "button", onClick: async () => { try { const sig = await openSignaturePad({ title: "توقيع العميل على عرض السعر" }); if (!sig) return; await api("POST", `/api/documents/${id}/status`, { status: "approved", signature: sig }); toast("تم اعتماد العرض"); reload(); } catch (e) { toast(e.message, "err"); } } }, "اعتماد العميل (توقيع)"), h("button", { class: "btn danger", type: "button", onClick: async () => { await api("POST", `/api/documents/${id}/status`, { status: "rejected" }); reload(); } }, "رفض"));
  if (d.type === "quote" && d.status === "approved" && fin) act.push(h("button", { class: "btn gold", type: "button", onClick: async () => { try { const r = await api("POST", `/api/documents/${id}/convert`, {}); toast("تم إصدار الفاتورة"); m.close(); docView(r.id, user, done); done?.(); } catch (e) { toast(e.message, "err"); } } }, "تحويل إلى فاتورة"));
  if (d.type === "invoice" && fin && d.remaining > 0 && d.status !== "cancelled") act.push(h("button", { class: "btn gold", type: "button", onClick: () => { const a = h("input", { type: "number", min: 1, value: d.remaining }), me = h("select", null, [["cash", "نقدي"], ["card", "بطاقة"], ["transfer", "تحويل"], ["wallet", "محفظة"]].map(([v, l]) => h("option", { value: v }, l))), er = h("p", { class: "form-error" }); const pm = modal({ title: "تسجيل دفعة", body: h("div", null, er, field("المبلغ", a), field("الطريقة", me)), footer: [h("button", { class: "btn gold", type: "button", onClick: async () => { try { await api("POST", `/api/documents/${id}/payments`, { amount: Number(a.value), method: me.value }); pm.close(); toast("تم التسجيل"); reload(); } catch (e) { er.textContent = e.message; } } }, "حفظ")] }); } }, "تسجيل دفعة"));
  const m = modal({ title: `${d.type === "quote" ? "عرض سعر" : "فاتورة"} ${d.number}`, subtitle: d.customerName, wide: true, body: h("div", { class: "doc-view" }, h("span", { class: `badge ${DST[d.status][1]}` }, DST[d.status][0]), h("div", { class: "table-wrap" }, h("table", { class: "tbl" }, h("thead", null, h("tr", null, ["البند", "الكمية", "السعر", "الإجمالي"].map(x => h("th", null, x)))), h("tbody", null, d.items.map(i => h("tr", null, h("td", null, i.name), h("td", null, i.qty), h("td", null, fmtMoney(i.price)), h("td", null, fmtMoney(i.qty * i.price))))))), h("p", null, d.discount ? `خصم ${fmtMoney(d.discount)} — ` : "", h("b", null, `الإجمالي ${fmtMoney(d.total)} جنيه`), d.type === "invoice" ? ` — مدفوع ${fmtMoney(d.paid)} — متبقي ${fmtMoney(d.remaining)}` : ""), d.payments?.length > 0 && h("small", { class: "muted" }, d.payments.map(p => `${fmtMoney(p.amount)} (${p.byName})`).join(" • ")), d.notes && h("p", { class: "muted" }, d.notes)), footer: act });
}

/** صفحة المستندات والتحصيل */
export async function docsPage(root, user) {
  const fin = hasPerm(user, "finance_manage"), isAdmin = user.role === "admin";
  root.replaceChildren(h("div", { class: "dk-page gk-page" }, pageHead("المال", "المستندات والتحصيل", "عروض الأسعار والفواتير والتحصيل وحساب الشركة الأم"), tabs([
    { id: "docs", label: "العروض والفواتير", render: docs }, { id: "col", label: "التحصيل", render: collections }, { id: "co", label: "الشركة الأم", render: company }, { id: "pl", label: "قائمة الأسعار", render: priceList }])));
  async function docs(box) {
    const type = h("select", null, h("option", { value: "" }, "الكل"), h("option", { value: "quote" }, "عروض الأسعار"), h("option", { value: "invoice" }, "الفواتير"), h("option", { value: "unpaid" }, "فواتير غير مسددة")), qin = h("input", { type: "search", placeholder: "رقم/اسم/هاتف…" }), list = h("div", { class: "leave-list" });
    async function load() { const p = new URLSearchParams(); if (type.value === "unpaid") { p.set("type", "invoice"); p.set("unpaid", "1"); } else if (type.value) p.set("type", type.value); if (qin.value.trim()) p.set("q", qin.value.trim()); const { documents } = await api("GET", `/api/documents?${p}`);
      list.replaceChildren(...(documents.length ? documents.map(d => h("button", { type: "button", class: "leave-row doc-card", onClick: () => docView(d.id, user, load) }, h("div", { class: "leave-main" }, h("b", null, `${d.type === "quote" ? "عرض" : "فاتورة"} ${d.number}`), h("span", null, d.customerName), h("small", { class: "muted" }, d.type === "invoice" ? `${fmtMoney(d.total)} — متبقي ${fmtMoney(d.remaining)}` : `${fmtMoney(d.total)} جنيه`)), h("span", { class: `badge ${DST[d.status][1]}` }, DST[d.status][0]))) : [empty("لا توجد مستندات")])); }
    type.addEventListener("change", load); let t; qin.addEventListener("input", () => { clearTimeout(t); t = setTimeout(load, 300); });
    box.replaceChildren(h("div", { class: "toolbar" }, type, qin, h("button", { class: "btn gold", type: "button", onClick: () => docEditor({ type: "quote", done: id => docView(id, user, load) }) }, "عرض سعر"), fin && h("button", { class: "btn", type: "button", onClick: () => docEditor({ type: "invoice", done: id => docView(id, user, load) }) }, "فاتورة")), list); await load();
  }
  async function collections(box) {
    const from = h("input", { type: "date", value: mon() }), to = h("input", { type: "date", value: today() }), out = h("div");
    async function load() {
      const d = await api("GET", `/api/finance/collections?from=${from.value}&to=${to.value}`);
      out.replaceChildren(h("p", { class: "muted" }, `مستحقات على العملاء (فواتير غير مسددة): ${fmtMoney(d.receivables.amount)} جنيه في ${fmtNum(d.receivables.count)} فاتورة`),
        h("div", { class: "table-wrap" }, h("table", { class: "tbl" }, h("thead", null, h("tr", null, ["الفني", "زيارات", "حصّل", "سلّم", "المتبقي عنده", ""].map(x => h("th", null, x)))), h("tbody", null, d.rows.map(r => h("tr", null, h("td", null, r.name), h("td", null, r.visits), h("td", null, fmtMoney(r.collected)), h("td", null, fmtMoney(r.handedOver)), h("td", null, h("b", { class: r.outstanding > 0 ? "neg" : "" }, fmtMoney(r.outstanding))), h("td", null, fin && h("button", { class: "btn small gold", type: "button", onClick: () => { const a = h("input", { type: "number", min: 1, value: Math.max(1, r.outstanding) }), n = h("input", { placeholder: "ملاحظة" }), er = h("p", { class: "form-error" }); const hm = modal({ title: `استلام نقدية من ${r.name}`, body: h("div", null, er, field("المبلغ", a), field("ملاحظة", n)), footer: [h("button", { class: "btn gold", type: "button", onClick: async () => { try { await api("POST", "/api/finance/collections/handover", { technicianId: r.id, amount: Number(a.value), note: n.value }); hm.close(); toast("تم التسجيل"); load(); } catch (e) { er.textContent = e.message; } } }, "تسجيل")] }); } }, "استلام"))))))));
    }
    from.addEventListener("change", load); to.addEventListener("change", load); box.replaceChildren(h("div", { class: "toolbar" }, field("من", from), field("إلى", to)), out); await load();
  }
  async function company(box) {
    const from = h("input", { type: "date", value: mon() }), to = h("input", { type: "date", value: today() }), out = h("div");
    async function load() {
      const d = await api("GET", `/api/finance/company-statement?from=${from.value}&to=${to.value}`);
      out.replaceChildren(d.rows.length ? h("div", { class: "table-wrap" }, h("table", { class: "tbl" }, h("thead", null, h("tr", null, ["الماركة", "زيارات", "المستحق", "المستلم", "المتبقي", ""].map(x => h("th", null, x)))), h("tbody", null, d.rows.map(r => h("tr", null, h("td", null, r.brand), h("td", null, r.visits), h("td", null, fmtMoney(r.due)), h("td", null, fmtMoney(r.received)), h("td", null, h("b", null, fmtMoney(r.remaining))), h("td", null, fin && r.remaining > 0 && h("button", { class: "btn small gold", type: "button", onClick: async () => { const a = h("input", { type: "number", min: 1, value: r.remaining }), er = h("p", { class: "form-error" }); const sm = modal({ title: `تسوية ${r.brand}`, body: h("div", null, er, field("المبلغ المستلم", a)), footer: [h("button", { class: "btn gold", type: "button", onClick: async () => { try { await api("POST", "/api/finance/company-settlements", { brand: r.brand === "بدون ماركة" ? "" : r.brand, from: from.value, to: to.value, due: r.due, received: Number(a.value) }); sm.close(); toast("تم التسجيل"); load(); } catch (e) { er.textContent = e.message; } } }, "تسجيل")] }); } }, "تسجيل استلام"))))))) : empty("لا توجد زيارات مستحقة في الفترة"));
    }
    from.addEventListener("change", load); to.addEventListener("change", load); box.replaceChildren(h("div", { class: "toolbar" }, field("من", from), field("إلى", to)), out); await load();
  }
  async function priceList(box) {
    const { items } = await api("GET", "/api/price-items"), reload = () => priceList(box);
    const n = h("input", { placeholder: "الاسم" }), k = h("select", null, [["service", "خدمة"], ["part", "قطعة"], ["fault", "عطل"]].map(([v, l]) => h("option", { value: v }, l))), pr = h("input", { type: "number", min: 0, placeholder: "السعر" }), br = h("input", { placeholder: "ماركة (اختياري)" });
    box.replaceChildren(fin && h("div", { class: "toolbar" }, n, k, br, pr, h("button", { class: "btn gold", type: "button", onClick: async () => { try { await api("POST", "/api/price-items", { name: n.value, kind: k.value, brand: br.value, price: Number(pr.value) }); reload(); } catch (e) { toast(e.message, "err"); } } }, "إضافة")),
      items.length ? h("div", { class: "table-wrap" }, h("table", { class: "tbl" }, h("tbody", null, items.map(i => h("tr", null, h("td", null, i.name), h("td", null, { service: "خدمة", part: "قطعة", fault: "عطل" }[i.kind]), h("td", null, i.brand || "—"), h("td", null, fmtMoney(i.price)), h("td", null, fin && h("button", { class: "btn small danger", type: "button", onClick: async () => { await api("DELETE", `/api/price-items/${i.id}`); reload(); } }, "حذف"))))))) : empty("القائمة فارغة", "أضف الخدمات والقطع وأسعارها لتظهر عند إنشاء العروض"));
  }
}
