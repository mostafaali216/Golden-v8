import { h, api, modal, field, toast, empty, pageHead, tabs, confirmBox, fmtMoney, fmtNum, fmtDateTime, icon, statTile, downloadApi, waLink } from "../ui.js";

const wrap = (...k) => h("div", { class: "dk-page gk-page" }, ...k);
const MB = n => n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

/** سجل التدقيق الشامل */
export async function auditPage(root) {
  let off = 0; const F = { entity: "", q: "", from: "", to: "" }, list = h("div"), more = h("button", { class: "btn", type: "button", hidden: true }, "عرض المزيد");
  const ent = h("select", { "aria-label": "النوع" }, h("option", { value: "" }, "كل الأنواع")), qin = h("input", { type: "search", placeholder: "بحث في التفاصيل…" }), f = h("input", { type: "date", "aria-label": "من" }), t = h("input", { type: "date", "aria-label": "إلى" });
  let rows = [];
  async function load(reset) {
    if (reset) { off = 0; rows = []; } Object.assign(F, { entity: ent.value, q: qin.value.trim(), from: f.value, to: t.value });
    const qs = new URLSearchParams({ limit: 100, offset: off, ...Object.fromEntries(Object.entries(F).filter(([, v]) => v)) }), d = await api("GET", `/api/audit?${qs}`);
    if (reset && ent.options.length === 1) d.entities.forEach(e => ent.append(h("option", { value: e }, e))); rows = rows.concat(d.rows); off += d.rows.length; more.hidden = d.rows.length < 100;
    list.replaceChildren(rows.length ? h("div", { class: "table-wrap" }, h("table", { class: "tbl" }, h("thead", null, h("tr", null, ["الوقت", "المستخدم", "العملية", "التفاصيل", "المبلغ"].map(x => h("th", null, x)))), h("tbody", null, rows.map(r => h("tr", null, h("td", null, fmtDateTime(r.at)), h("td", null, r.actor || "—"), h("td", null, h("small", { dir: "ltr" }, r.action), r.entityId ? h("small", { class: "muted" }, ` #${r.entityId}`) : null), h("td", null, r.details), h("td", null, r.amount != null ? fmtMoney(r.amount) : "")))))) : empty("لا توجد سجلات"));
  }
  more.addEventListener("click", () => load(false)); let tm; qin.addEventListener("input", () => { clearTimeout(tm); tm = setTimeout(() => load(true), 350); }); [ent, f, t].forEach(x => x.addEventListener("change", () => load(true)));
  root.replaceChildren(wrap(pageHead("الإدارة", "سجل التدقيق", "كل عملية كتابة في النظام: من فعلها ومتى (لا تُسجَّل كلمات المرور ولا الملفات)"), h("div", { class: "toolbar" }, ent, qin, f, t), list, h("div", { class: "actions" }, more))); await load(true);
}

/** النسخ الاحتياطي + التقارير المجدولة */
export async function backupPage(root) {
  const defs = [
    { id: "b", label: "النسخ الاحتياطي", render: async b => {
      const d = await api("GET", "/api/backups"), en = h("input", { type: "checkbox", checked: d.enabled }), keep = h("input", { type: "number", min: 2, max: 30, value: d.keep }), hr = h("input", { type: "number", min: 0, max: 23, value: d.hour });
      const last = d.items.find(x => x.status === "ok");
      b.replaceChildren(h("div", { class: "stats" }, statTile("آخر نسخة ناجحة", last ? fmtDateTime(last.at) : "لا يوجد", "box", last ? "green" : "red"), statTile("عدد النسخ", fmtNum(d.items.filter(x => x.status === "ok").length), "file", "blue")),
        h("section", { class: "card" }, h("h3", null, "الإعدادات"), h("label", { class: "check" }, en, " نسخ يومي تلقائي"), h("div", { class: "form-grid" }, field("الاحتفاظ بآخر (نسخة)", keep), field("ساعة التنفيذ (UTC)", hr, { hint: "1 UTC = 3 صباحًا بتوقيت القاهرة (شتاءً)" })), h("div", { class: "actions" }, h("button", { class: "btn", type: "button", onClick: async () => { try { await api("PUT", "/api/backups/settings", { enabled: en.checked, keep: keep.value, hour: hr.value }); toast("تم الحفظ"); } catch (e) { toast(e.message, "err"); } } }, "حفظ الإعدادات"), h("button", { class: "btn gold", type: "button", onClick: async e => { const bt = e.currentTarget; bt.disabled = true; try { const r = await api("POST", "/api/backups", {}); toast(`تم: ${r.tables} جدول / ${fmtNum(r.rows)} صف`); defs[0].render(b); } catch (er) { toast(er.message, "err"); bt.disabled = false; } } }, icon("plus", 16), "نسخة الآن"))),
        h("section", { class: "card" }, h("h3", null, "النسخ"), h("div", { class: "leave-list" }, d.items.map(x => h("div", { class: "leave-row" }, h("div", { class: "leave-main" }, h("b", null, fmtDateTime(x.at)), h("span", { class: `badge ${x.status === "ok" ? "green" : "red"}` }, x.status === "ok" ? (x.kind === "auto" ? "تلقائي" : "يدوي") : "فشل"), h("small", null, x.status === "ok" ? `${MB(x.size)} · ${x.tables} جدول · ${fmtNum(x.rows)} صف` : x.error)), x.status === "ok" && h("button", { class: "btn sm", type: "button", onClick: () => downloadApi(`/api/backups/${x.id}/download`, `golden-backup-${String(x.at).slice(0, 10)}.json.gz`).catch(e => toast(e.message, "err")) }, icon("download", 15), "تنزيل"))))),
        h("p", { class: "muted" }, "النسخة تشمل كل جداول قاعدة البيانات (بدون الجلسات). الملفات المرفوعة (صور/مرفقات) تُحفظ في التخزين نفسه ولا تدخل ضمن النسخة. الاستعادة تتم يدويًا من فريق التقنية."));
    } },
    { id: "r", label: "التقارير المجدولة", render: async b => {
      const d = await api("GET", "/api/reports/scheduled"), w = h("input", { type: "checkbox", checked: d.weekly }), mo = h("input", { type: "checkbox", checked: d.monthly }), wd = h("select", null, ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"].map((n, i) => h("option", { value: i, selected: i === d.weekday }, n)));
      const view = async id => { const r = await api("GET", `/api/reports/scheduled/${id}`), x = r.data, t = x.totals, txt = `📊 ${r.title}\nزيارات: ${t.visits}\nالإيراد: ${fmtMoney(t.revenue)}\nصافي الربح: ${fmtMoney(t.profit)}\nبلاغات جديدة: ${x.orders}${x.faults[0] ? `\nأكثر عطل: ${x.faults[0].name} (${x.faults[0].count})` : ""}`; modal({ title: r.title, wide: true, body: h("div", null, h("div", { class: "stats" }, statTile("زيارات", fmtNum(t.visits), "orders", "blue"), statTile("الإيراد", fmtMoney(t.revenue), "finance", "green", true), statTile("الربح", fmtMoney(t.profit), "chart", t.profit >= 0 ? "gold" : "red", true)), h("pre", { class: "rpt-pre" }, txt)), footer: h("div", { class: "actions" }, h("button", { class: "btn gold", type: "button", onClick: () => downloadApi(`/api/reports/scheduled/${id}/xlsx`, `golden-report-${x.from}_${x.to}.xlsx`).catch(e => toast(e.message, "err")) }, icon("download", 15), "Excel"), h("a", { class: "btn", href: waLink("", txt), target: "_blank", rel: "noopener" }, icon("chat", 15), "مشاركة واتساب")) }); };
      b.replaceChildren(h("section", { class: "card" }, h("h3", null, "الجدولة"), h("label", { class: "check" }, w, " تقرير أسبوعي كل "), wd, h("label", { class: "check" }, mo, " تقرير شهري (أول كل شهر)"), h("div", { class: "actions" }, h("button", { class: "btn", type: "button", onClick: async () => { try { await api("PUT", "/api/reports/scheduled", { weekly: w.checked, monthly: mo.checked, weekday: wd.value }); toast("تم الحفظ"); } catch (e) { toast(e.message, "err"); } } }, "حفظ"), h("button", { class: "btn gold", type: "button", onClick: async e => { const bt = e.currentTarget; bt.disabled = true; try { const r = await api("POST", "/api/reports/scheduled/run", {}); toast("تم إنشاء تقرير آخر 30 يومًا"); defs[1].render(b); view(r.id); } catch (er) { toast(er.message, "err"); bt.disabled = false; } } }, "إنشاء تقرير الآن")), h("small", { class: "muted" }, "يصل إشعار للمدير والمحاسب عند صدور التقرير. الإرسال بالإيميل غير مفعّل؛ استخدم زر المشاركة عبر واتساب.")),
        h("div", { class: "leave-list" }, d.items.length ? d.items.map(r => h("button", { class: "leave-row doc-card", type: "button", onClick: () => view(r.id) }, h("div", { class: "leave-main" }, h("b", null, r.title), h("small", null, fmtDateTime(r.at))))) : [empty("لا توجد تقارير بعد")]));
    } },
  ];
  root.replaceChildren(wrap(pageHead("الإدارة", "النسخ والتقارير", "نسخ احتياطي تلقائي وتقارير أسبوعية/شهرية"), tabs(defs, "b")));
}
