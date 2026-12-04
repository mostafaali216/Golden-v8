import { h, icon, api, fmtNum, empty, hasPerm } from "../ui.js";

export async function dashboard(root, user) {
  const d = await api("GET", "/api/dashboard");
  const unreadChat = await api("GET", "/api/chat/unread").then(r => r.total).catch(() => 0);
  const can = p => !p || hasPerm(user, p);
  /* كل بطاقة تفتح القسم المختص بها (مع التصفية المناسبة) إن كان للمستخدم صلاحيته */
  const tile = (label, value, ico, tone, href, perm) => {
    const body = [h("div", { class: `ico ${tone}` }, icon(ico, 22)), h("div", null, h("span", null, label), h("strong", { class: "num" }, fmtNum(value)))];
    return href && can(perm) ? h("a", { class: "stat stat-link", href, "aria-label": `${label}: ${fmtNum(value)} — افتح القسم` }, ...body, h("span", { class: "go" }, icon("back", 18))) : h("div", { class: "stat" }, ...body);
  };
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
  const max = Math.max(1, ...d.last14.map(x => x.n));
  const bars = d.last14.length ? h("div", { class: "bars" }, d.last14.map(x => { const i = h("i", null); i.style.height = `${Math.max(3, x.n / max * 100)}%`; const bar = h(can("archive") ? "a" : "div", { class: "bar", title: `${x.d}: ${x.n} — افتح الأرشيف لهذا اليوم`, ...(can("archive") ? { href: `#/archive?from=${x.d}&to=${x.d}` } : {}) }, i, h("small", null, `${x.d.slice(8)}/${x.d.slice(5, 7)}`)); return bar; })) : empty("لا زيارات منجزة بعد", "ستظهر هنا حركة آخر 14 يومًا");
  const techs = d.technicians.length ? h("div", { class: "table-wrap" }, h("table", { class: "tbl tech-stats" }, h("thead", null, h("tr", null, ["الفني", "زيارات مفتوحة", "تمت اليوم"].map(t => h("th", null, t)))), h("tbody", null, d.technicians.map(t => h("tr", { class: can("orders_view") ? "row-link" : "", onClick: e => { if (can("orders_view") && !e.target.closest("a")) location.hash = `#/orders?f=open&tech=${t.id}`; } },
    h("td", null, h("div", { class: "tech-ident" }, t.avatar_path ? h("img", { class: "avatar", src: `/api/accounts/${t.id}/avatar`, alt: "" }) : h("span", { class: "avatar" }, t.name.slice(0, 1)), h("b", null, t.name))),
    h("td", { class: "num" }, can("orders_view") ? h("a", { class: "cell-link", href: `#/orders?f=open&tech=${t.id}`, title: "افتح بلاغات الفني المفتوحة" }, fmtNum(t.open)) : fmtNum(t.open)), h("td", { class: "num" }, can("archive") ? h("a", { class: "cell-link", href: `#/archive?tech=${t.id}&from=${today}&to=${today}`, title: "زيارات الفني المنجزة اليوم" }, fmtNum(t.doneToday)) : fmtNum(t.doneToday))))))) : empty("لا يوجد فنيون", "أضف فنيين من صفحة المستخدمين");
  root.replaceChildren(h("div", { class: "page" },
    h("div", { class: "page-head" }, h("div", null, h("span", { class: "eyebrow" }, "نظرة عامة"), h("h2", null, "لوحة الإحصائيات"), h("p", null, "ما يحتاج قرارك الآن، وحركة الفريق في مكان واحد.")), h("div", { class: "actions" }, h("a", { class: "btn gold", href: "#/orders" }, icon("plus"), "بلاغ جديد"))),
    h("div", { class: "stats" },
      tile("بلاغات متأخرة (+24 ساعة)", d.overdue, "clock", "red", "#/orders?f=overdue", "orders_view"), tile("بانتظار التوزيع", d.unassigned, "team", "gold", "#/orders?f=unassigned", "orders_view"),
      tile("بانتظار المتابعة", d.counts.pendingFollowup, "followup", "violet", "#/followup", "followup"), tile("تحتاج قطع غيار", d.counts.needsParts, "box", "blue", "#/orders?status=needs_parts", "orders_view"),
      tile("لم تصل للفني بعد", d.unopened, "eye", "gold", "#/orders?f=unopened", "orders_view"), tile("مواعيد اليوم", d.todayScheduled, "orders", "green", "#/orders?f=today", "orders_view")),
    h("div", { class: "section-label" }, "اختصارات الأقسام"),
    h("div", { class: "stats" },
      tile("شكاوى مفتوحة", d.openComplaints, "complaint", "red", "#/complaints", "complaints"), tile(d.warehouse?.lowStock ? `طلبات مخزن مفتوحة · ${d.warehouse.lowStock} نواقص` : "طلبات مخزن مفتوحة", d.warehouse?.openRequests, "store", "blue", "#/warehouse", "warehouse_view"),
      tile("سلف بانتظار المراجعة", d.pendingAdvances, "wallet", "violet", "#/finance", "finance_view"),
      tile("اكتملت اليوم", d.completedToday, "archive", "blue", `#/archive?from=${today}&to=${today}`, "archive"), tile("رسائل غير مقروءة", unreadChat, "chat", "green", "#/chat")),
    h("div", { class: "grid-2" },
      h("section", { class: "card" }, h("div", { class: "card-head" }, h("h3", null, "الزيارات المنجزة آخر 14 يومًا")), h("div", { class: "card-body" }, bars)),
      h("section", { class: "card" }, h("div", { class: "card-head" }, h("h3", null, "حالة الفنيين اليوم"), h("small", { class: "muted" }, "المفتوح حاليًا والزيارات المكتملة بتاريخ اليوم")), h("div", { class: "card-body" }, techs)))));
}
