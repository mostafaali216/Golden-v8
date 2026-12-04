/* تقارير الفنيين — لوحات رسوم: ترتيب الإنتاجية + توزيع الحالات + جدول تفصيلي */
import { h, icon, api, fmtNum, fmtMoney, empty, dataTable, pageHead, toCsvDownload, panel, bar, statTile, countUp } from "../dk.js";

export async function reports(root) {
  const today = new Date().toISOString().slice(0, 10), start = new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10);
  const from = h("input", { type: "date", value: start }), to = h("input", { type: "date", value: today }), box = h("div", { class: "dk-rep" }); let data = null, seq = 0;
  async function load() {
    const my = ++seq; const d = await api("GET", `/api/reports/technicians?from=${from.value}&to=${to.value}`); if (my !== seq) return; data = d;
    if (!d.rows.length) return box.replaceChildren(empty("لا فنيين"));
    const sum = k => d.rows.reduce((a, r) => a + (Number(r[k]) || 0), 0), rated = d.rows.filter(r => r.rating != null), avg = rated.length ? rated.reduce((a, r) => a + r.rating, 0) / rated.length : null, max = Math.max(1, ...d.rows.map(r => r.completed));
    const ranked = [...d.rows].sort((a, b) => b.completed - a.completed);
    const dist = [["منجزة", sum("completed"), "green"], ["قيد المتابعة", sum("pending"), "violet"], ["قطع غيار", sum("needsParts"), "blue"], ["مؤجلة", sum("postponed"), "gold"], ["لم تكتمل", sum("notCompleted"), "red"], ["ملغاة", sum("cancelled"), "gray"]], totalAll = Math.max(1, dist.reduce((a, x) => a + x[1], 0));
    const seg = h("div", { class: "dk-stackbar" }, dist.filter(x => x[1]).map(([l, n, t]) => { const i = h("i", { class: t, title: `${l}: ${n}` }); i.style.flexGrow = n; return i; }));
    box.replaceChildren(
      h("div", { class: "dk-kpistrip four" }, statTile("زيارات منجزة", sum("completed"), "check", "green"), statTile("مكررة", sum("repeats"), "alert", "red"), statTile("متوسط التقييم", avg == null ? 0 : Math.round(avg * 10) / 10, "chart", "gold"), statTile("تكلفة القطع", sum("partsCost"), "box", "blue", true)),
      h("div", { class: "dash-grid rep-grid" },
        panel("ترتيب الإنتاجية", h("div", { class: "dk-board" }, ranked.map((r, i) => h("div", { class: "board-row" }, h("span", { class: "rank" }, i + 1), h("div", { class: "board-main" }, h("b", null, r.name), bar(r.completed, max, "green")), h("div", { class: "board-n" }, h("span", { class: "n green" }, fmtNum(r.completed)), r.rating != null && h("span", { class: "n gold" }, `★ ${r.rating}`))))), { sub: "عدد الزيارات المنجزة خلال الفترة", cls: "span-2" }),
        panel("توزيع الحالات", h("div", null, seg, h("div", { class: "dk-legend" }, dist.map(([l, n, t]) => h("div", null, h("i", { class: t }), h("span", null, l), h("b", { class: "num" }, `${fmtNum(n)} · ${Math.round(n / totalAll * 100)}%`)))))))),
      panel("التفصيل لكل فني", dataTable(["الفني", "منجزة", "قيد المتابعة", "لم تكتمل", "قطع غيار", "مؤجلة", "ملغاة", "مكررة", "التقييم", "تكلفة القطع"], d.rows.map(r => h("tr", null, h("td", null, h("b", null, r.name)), h("td", { class: "num" }, h("b", null, r.completed)), h("td", { class: "num" }, r.pending), h("td", { class: "num" }, r.notCompleted), h("td", { class: "num" }, r.needsParts), h("td", { class: "num" }, r.postponed), h("td", { class: "num" }, r.cancelled), h("td", { class: "num" }, r.repeats ? h("span", { class: "dk-pill red" }, r.repeats) : "—"), h("td", { class: "num" }, r.rating != null ? `${r.rating} / 5` : "—"), h("td", { class: "num" }, fmtMoney(r.partsCost))))));
  }
  [from, to].forEach(i => i.addEventListener("change", () => from.value && to.value && load().catch(() => {})));
  root.replaceChildren(h("div", { class: "dk-page" }, pageHead("الأداء", "تقارير الفنيين", "قارن إنتاجية الفنيين وجودتهم خلال أي فترة.", [h("label", { class: "dk-datef" }, h("small", null, "من"), from), h("label", { class: "dk-datef" }, h("small", null, "إلى"), to), h("button", { class: "dk-btn", type: "button", onClick: () => data && toCsvDownload(`technicians-${from.value}_${to.value}.csv`, [["الفني", "منجزة", "قيد المتابعة", "لم تكتمل", "قطع", "مؤجلة", "ملغاة", "مكررة", "التقييم", "تكلفة القطع"], ...data.rows.map(r => [r.name, r.completed, r.pending, r.notCompleted, r.needsParts, r.postponed, r.cancelled, r.repeats, r.rating, r.partsCost])]) }, "تصدير CSV")]), box));
  await load();
}
