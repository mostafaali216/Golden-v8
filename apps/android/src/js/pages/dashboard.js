/* الرئيسية — شريط مؤشرات قابل للتمرير + شبكة اختصارات + فريق اليوم (نفس endpoints الموقع) */
import { h, gi, api, fmtNum, page, group, row, empty, stagger, countUp, ring, pill, cairoToday } from "../gk.js";
import { hasPerm as hp } from "../ui.js";

export async function dashboard(root, user) {
  const [d, unread] = await Promise.all([api("GET", "/api/dashboard"), api("GET", "/api/chat/unread").then(r => r.total).catch(() => 0)]);
  const can = p => !p || hp(user, p);
  const go = (href, perm) => () => { if (can(perm)) location.hash = href; };
  const today = cairoToday();

  /* مؤشرات كبيرة */
  const kpis = [
    ["متأخرة +24 ساعة", d.overdue, "clock", "red", "#/orders?f=overdue", "orders_view"],
    ["بانتظار التوزيع", d.unassigned, "team", "gold", "#/orders?f=unassigned", "orders_view"],
    ["لم تصل للفني بعد", d.unopened, "eye", "gold", "#/orders?f=unopened", "orders_view"],
    ["مواعيد اليوم", d.todayScheduled, "visits", "green", "#/orders?f=today", "orders_view"],
    ["اكتملت اليوم", d.completedToday, "done", "blue calm", `#/archive?from=${today}&to=${today}`, "archive"],
    ["بانتظار المتابعة", d.counts.pendingFollowup, "followup", "violet", "#/followup", "followup"],
    ["تحتاج قطع غيار", d.counts.needsParts, "box", "blue", "#/orders?status=needs_parts", "orders_view"],
  ].map(([label, v, ico, tone, href, perm], i) => {
    const num = h("strong", null, "0");
    const c = h("button", { class: `gk-kpi ${tone}`, type: "button", style: `--i:${i}`, onClick: go(href, perm) }, h("span", { class: "gk-kpi-ico" }, gi(ico, 26)), num, h("small", null, label), h("i", { class: "gk-kpi-go" }, gi("back", 18)));
    setTimeout(() => countUp(num, v), 120 + i * 70); return c;
  });
  const dots = h("div", { class: "gk-dots" }, kpis.map((_, i) => h("i", { class: i ? "" : "on" })));
  const car = h("div", { class: "gk-car" }, kpis);
  car.addEventListener("scroll", () => { const mid = car.getBoundingClientRect().left + car.clientWidth / 2; let best = 0, bd = 1e9; [...car.children].forEach((c, i) => { const r = c.getBoundingClientRect(), d = Math.abs(r.left + r.width / 2 - mid); if (d < bd) { bd = d; best = i; } }); dots.childNodes.forEach((n, k) => n.classList.toggle("on", k === best)); }, { passive: true });

  /* اختصارات الأقسام */
  const quick = [
    ["شكاوى", d.openComplaints, "complaint", "#/complaints", "complaints"],
    ["المخازن", d.warehouse?.openRequests, "store", "#/warehouse", "warehouse_view"],
    ["سلف", d.pendingAdvances, "finance", "#/finance", "finance_view"],
    ["الأرشيف", null, "archive", "#/archive", "archive"],
    ["الرسائل", unread, "chat", "#/chat", null],
    ["التقارير", null, "reports", "#/reports", "reports"],
  ].filter(q => can(q[4])).map(([l, v, ico, href]) => h("button", { class: "gk-quick", type: "button", onClick: () => { location.hash = href; } }, h("span", { class: "gk-quick-ico" }, gi(ico, 24), v > 0 && h("i", { class: "gg-badge" }, fmtNum(v))), h("span", null, l)));

  /* حركة آخر 14 يومًا */
  const max = Math.max(1, ...d.last14.map(x => x.n));
  const spark = d.last14.length ? h("div", { class: "gk-spark" }, d.last14.map((x, i) => { const b = h("button", { class: "gk-spark-bar", type: "button", style: `--h:${Math.max(6, x.n / max * 100)}%;--i:${i}`, "aria-label": `${x.d}: ${x.n}`, onClick: () => can("archive") && (location.hash = `#/archive?from=${x.d}&to=${x.d}`) }, h("i"), h("small", null, x.d.slice(8))); return b; })) : empty("لا زيارات منجزة بعد", "ستظهر هنا حركة آخر 14 يومًا", "dashboard");
  const total14 = d.last14.reduce((a, x) => a + x.n, 0);

  /* فريق اليوم */
  const team = d.technicians.length ? d.technicians.map(t => {
    const pct = t.open + t.doneToday ? Math.round(t.doneToday / (t.open + t.doneToday) * 100) : 0;
    return row({ title: t.name, sub: `${fmtNum(t.open)} مفتوحة · ${fmtNum(t.doneToday)} تمت اليوم`, lead: t.avatar_path ? h("img", { class: "gk-av", src: `/api/accounts/${t.id}/avatar`, alt: "" }) : h("span", { class: "gk-av" }, t.name.slice(0, 1)), trail: ring(pct, { size: 44, label: `${pct}%` }), onClick: can("orders_view") ? () => { location.hash = `#/orders?f=open&tech=${t.id}`; } : undefined });
  }) : [empty("لا يوجد فنيون", "أضف فنيين من المستخدمين", "team")];

  root.replaceChildren(page(
    h("section", null, car, dots),
    h("h4", { class: "gk-h" }, "اختصارات"), h("div", { class: "gk-quick-grid" }, quick),
    h("section", { class: "gk-panel" }, h("div", { class: "gk-panel-head" }, h("h4", null, "آخر 14 يومًا"), pill(`${fmtNum(total14)} زيارة`, "gold")), spark),
    group("فريق اليوم", ...team)));
  stagger(root.querySelector(".gk-quick-grid"));
  stagger(root.querySelector(".gk-group-body"));
}
