import { h, api, fmtNum, fmtMoney, empty, dataTable, pageHead, toCsvDownload } from "../ui.js";

export async function reports(root) {
  const today = new Date().toISOString().slice(0, 10), start = new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10);
  const from = h("input", { type: "date", value: start }), to = h("input", { type: "date", value: today }), box = h("div");
  let data = null;
  async function load() {
    data = await api("GET", `/api/reports/technicians?from=${from.value}&to=${to.value}`);
    const max = Math.max(1, ...data.rows.map(r => r.completed));
    box.replaceChildren(data.rows.length ? dataTable(["الفني", "منجزة", "قيد المتابعة", "لم تكتمل", "قطع غيار", "مؤجلة", "ملغاة", "مكررة", "التقييم", "تكلفة القطع"], data.rows.map(r => { const m = h("i"); m.style.width = `${r.completed / max * 100}%`; return h("tr", null, h("td", null, h("b", null, r.name), h("div", { class: "meter", style: "margin-top:6px" }, m)), h("td", { class: "num" }, h("b", null, r.completed)), h("td", { class: "num" }, r.pending), h("td", { class: "num" }, r.notCompleted), h("td", { class: "num" }, r.needsParts), h("td", { class: "num" }, r.postponed), h("td", { class: "num" }, r.cancelled), h("td", { class: "num" }, r.repeats ? h("span", { class: "badge red" }, r.repeats) : "—"), h("td", { class: "num" }, r.rating != null ? `${r.rating} / 5` : "—"), h("td", { class: "num" }, fmtMoney(r.partsCost))); })) : empty("لا فنيين"));
  }
  [from, to].forEach(i => i.addEventListener("change", () => from.value && to.value && load().catch(() => {})));
  root.replaceChildren(h("div", { class: "page" }, pageHead("الأداء", "تقارير الفنيين", "قارن إنتاجية الفنيين وجودتهم خلال أي فترة.", h("button", { class: "btn", onClick: () => data && toCsvDownload(`technicians-${from.value}_${to.value}.csv`, [["الفني", "منجزة", "قيد المتابعة", "لم تكتمل", "قطع", "مؤجلة", "ملغاة", "مكررة", "التقييم", "تكلفة القطع"], ...data.rows.map(r => [r.name, r.completed, r.pending, r.notCompleted, r.needsParts, r.postponed, r.cancelled, r.repeats, r.rating, r.partsCost])]) }, "تصدير CSV")),
    h("section", { class: "card" }, h("div", { class: "toolbar" }, h("label", { class: "inline" }, "من", from), h("label", { class: "inline" }, "إلى", to)), box)));
  await load();
}
