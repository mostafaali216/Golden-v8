/* تقارير الفنيين — حلقات وأعمدة */
import { h, gi, api, empty, skel, pill, ring, stagger, money, fmtNum, openSheet, btn, field, page, avatarMini, cairoToday } from "../gk.js";
import { toCsvDownload } from "../ui.js";

export async function reports(root) {
  const today = cairoToday(), start = new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10);
  let from = start, to = today, data = null; const box = h("div", { class: "gk-reports" }), rangeLbl = h("span", null);
  async function load() {
    rangeLbl.textContent = `${from} ← ${to}`; box.replaceChildren(skel(3, true));
    data = await api("GET", `/api/reports/technicians?from=${from}&to=${to}`);
    const max = Math.max(1, ...data.rows.map(r => r.completed));
    const sum = k => data.rows.reduce((a, r) => a + (r[k] || 0), 0);
    box.replaceChildren(
      h("div", { class: "gk-totals" }, [["منجزة", sum("completed"), "green"], ["قيد المتابعة", sum("pending"), "violet"], ["مكررة", sum("repeats"), "red"], ["قطع غيار", sum("needsParts"), "blue"]].map(([l, v, t]) => h("div", { class: `gk-total ${t}` }, h("strong", null, fmtNum(v)), h("small", null, l)))),
      ...(data.rows.length ? data.rows.map(r => h("article", { class: "gk-rep" },
        h("header", null, ring(r.completed / max * 100, { size: 58, label: fmtNum(r.completed) }), h("div", null, h("b", null, r.name), h("small", null, r.rating != null ? `التقييم ${r.rating} / 5` : "بلا تقييم")), r.repeats ? pill(`${r.repeats} مكررة`, "red") : null),
        h("div", { class: "gk-bars" }, [["قيد المتابعة", r.pending, "violet"], ["لم تكتمل", r.notCompleted, "red"], ["قطع غيار", r.needsParts, "blue"], ["مؤجلة", r.postponed, "teal"], ["ملغاة", r.cancelled, "gray"]].map(([l, v, t]) => h("div", { class: "gk-bar" }, h("small", null, l), h("div", null, h("i", { class: t, style: `--w:${Math.min(100, v / max * 100)}%` })), h("b", null, fmtNum(v))))),
        h("footer", null, h("small", null, "تكلفة القطع"), h("b", null, `${money(r.partsCost)} جنيه`)))) : [empty("لا فنيين", "", "reports")])); stagger(box);
  }
  function range() {
    const f = h("input", { type: "date", value: from }), t = h("input", { type: "date", value: to });
    const s = openSheet({ title: "الفترة", body: h("div", { class: "gk-form" }, field("من", f), field("إلى", t)), footer: btn("تطبيق", "gold", () => { if (f.value && t.value) { from = f.value; to = t.value; s.close(); load().catch(() => {}); } }, "check") });
  }
  const csv = () => data && toCsvDownload(`technicians-${from}_${to}.csv`, [["الفني", "منجزة", "قيد المتابعة", "لم تكتمل", "قطع", "مؤجلة", "ملغاة", "مكررة", "التقييم", "تكلفة القطع"], ...data.rows.map(r => [r.name, r.completed, r.pending, r.notCompleted, r.needsParts, r.postponed, r.cancelled, r.repeats, r.rating, r.partsCost])]);
  root.replaceChildren(page(h("div", { class: "gk-sticky" }, h("div", { class: "gk-search-row" }, h("button", { class: "gk-range", type: "button", onClick: range }, gi("clock", 18), rangeLbl), h("button", { class: "gk-icon-link", type: "button", "aria-label": "تصدير", onClick: csv }, gi("download", 22)))), box));
  await load();
}
