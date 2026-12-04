import { h, modal, waLink, icon, api, getServer, toast } from "./ui.js";
import { orderNo } from "./orderno.js";

const DEFAULTS = [
  { title: "تأكيد الموعد", text: "مرحبًا {customer}، معك مركز Golden للصيانة. نؤكد زيارة {device} بخصوص طلبك رقم {number} بتاريخ {date}. برجاء التأكيد وإرسال الموقع إن لزم." },
  { title: "الفني في الطريق", text: "مرحبًا {customer}، أنا {tech} من مركز Golden للصيانة في طريقي إليك الآن بخصوص طلبك رقم {number}." },
  { title: "طلب الموقع", text: "مرحبًا {customer}، من فضلك أرسل لنا موقعك على الخريطة (Location) لنصل إليك بسرعة. طلب رقم {number}." },
  { title: "تأجيل/اعتذار", text: "مرحبًا {customer}، نعتذر عن تأخر الزيارة بخصوص طلبك رقم {number}، وسنحدد لك موعدًا جديدًا في أقرب وقت. شكرًا لتفهمك." },
  { title: "ملخص بعد الزيارة", text: "شكرًا {customer} لثقتك في مركز Golden. تمت زيارة طلبك رقم {number} ({device}). لو عندك أي ملاحظة نحن في خدمتك." },
  { title: "رسالة حرة", text: "مرحبًا {customer}، معك مركز Golden للصيانة بخصوص طلبك رقم {number}." },
];

/** نافذة المدير لتعديل صيغ الرسائل (المتغيرات: {customer} {number} {device} {tech} {date}) */
function editTemplates(list, back) {
  const rows = list.map(t => ({ ...t })), box = h("div", { class: "wa-edit" });
  const draw = () => box.replaceChildren(...rows.map((r, i) => { const ti = h("input", { value: r.title, maxlength: 60 }), tx = h("textarea", { rows: 3, maxlength: 1000 }, r.text); ti.oninput = () => r.title = ti.value; tx.oninput = () => r.text = tx.value; return h("div", { class: "wa-edit-row" }, ti, tx, h("button", { class: "btn ghost sm", type: "button", onClick: () => { rows.splice(i, 1); draw(); } }, icon("trash", 14), "حذف")); }), h("button", { class: "btn ghost sm", type: "button", onClick: () => { rows.push({ title: "", text: "" }); draw(); } }, icon("plus", 14), "قالب جديد"));
  draw();
  const m = modal({ title: "تعديل صيغ رسائل واتساب", subtitle: "المتغيرات: {customer} اسم العميل · {number} رقم الطلب · {device} الجهاز · {tech} اسم الفني · {date} الموعد", body: box,
    footer: [h("button", { class: "btn ghost", type: "button", onClick: async () => { try { await api("PUT", "/api/wa-templates", { templates: null }); toast("عدنا للصيغ الافتراضية"); m.close(); back(); } catch (e) { toast(e.message, "err"); } } }, "استعادة الافتراضي"), h("button", { class: "btn gold", type: "button", onClick: async () => { try { await api("PUT", "/api/wa-templates", { templates: rows }); toast("تم الحفظ"); m.close(); back(); } catch (e) { toast(e.message, "err"); } } }, "حفظ")] });
}

/** قوالب رسائل واتساب جاهزة للعميل (تُفتح في واتساب بعد الاختيار) */
export async function waTemplates(o, user) {
  const no = orderNo(o), who = user?.displayName || "فريق الصيانة", c = o.customerName || "";
  const dev = [o.productType, o.applianceType, o.brand].filter(Boolean).join(" ");
  const date = o.scheduledFor ? String(o.scheduledFor).slice(0, 10) : "";
  const fill = t => t.replace(/\{customer\}/g, c).replace(/\{number\}/g, no).replace(/\{device\}/g, dev || "الصيانة").replace(/\{tech\}/g, who).replace(/\{date\}/g, date);
  let list = DEFAULTS; try { const r = await api("GET", "/api/wa-templates"); if (r.templates?.length) list = r.templates; } catch { /* الافتراضي */ }
  const T = list.map(t => [t.title, fill(t.text)]);
  const isAdmin = user?.role === "admin";
  const editBtn = isAdmin && h("button", { class: "btn ghost sm", type: "button", onClick: () => { m.close(); editTemplates(list, () => waTemplates(o, user)); } }, icon("edit", 15), "تعديل صيغ الرسائل");

  const m = modal({ title: "رسالة واتساب للعميل", subtitle: c, body: h("div", { class: "wa-tpl" }, editBtn, h("a", { class: "wa-row", href: "#", onClick: async e => {
      e.preventDefault();
      try {
        const r = await api("POST", `/api/orders/${o.id}/track-link`);
        const link = `${getServer() || location.origin}/#/track/${r.token}`;
        window.open(waLink(o.phone1 || o.phone2, `مرحبًا ${c}، تقدر تتابع حالة طلبك رقم ${no} من هنا: ${link}`), "_blank", "noopener");
        m.close();
      } catch (err) { toast(err.message, "err"); }
    } }, icon("chat", 18), h("div", null, h("b", null, "رابط تتبع الطلب"), h("small", null, "يرسل للعميل رابطًا يتابع منه حالة طلبه"))), ...T.map(([t, msg]) => h("a", { class: "wa-row", href: waLink(o.phone1 || o.phone2, msg), target: "_blank", rel: "noopener", onClick: () => setTimeout(() => m.close(), 200) }, icon("chat", 18), h("div", null, h("b", null, t), h("small", null, msg))))) });
}
