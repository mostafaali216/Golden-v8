/* لوحة القيادة — شبكة ودجتس لسطح المكتب (نفس بيانات /api/dashboard وكل المربعات تفتح قسمها) */
import { h, icon, api, hasPerm, fmtNum, countUp, panel, empty, areaChart, bar, pageHead } from "../dk.js";

export async function dashboard(root, user) {
  const [d, unreadChat] = await Promise.all([api("GET", "/api/dashboard"), api("GET", "/api/chat/unread").then(r => r.total).catch(() => 0)]);
  const can = p => !p || hasPerm(user, p);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
  const go = href => () => { location.hash = href; };

  /* شريط المؤشرات */
  const kpi = (label, value, ico, tone, href, perm, sub) => {
    const n = h("strong", { class: "num" }, "0"); countUp(n, value);
    const on = href && can(perm);
    return h(on ? "a" : "div", { class: `dk-widget kpi ${tone} ${on ? "link" : ""}`, ...(on ? { href, title: `${label} — افتح القسم` } : {}) },
      h("span", { class: "kpi-ico" }, icon(ico, 20)), h("div", { class: "kpi-t" }, h("small", null, label), n, sub && h("em", null, sub)), on && h("span", { class: "kpi-go" }, icon("back", 15)));
  };
  const todayStr = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
  const strip = h("div", { class: "dk-kpistrip" },
    kpi("بلاغات متأخرة +24 ساعة", d.overdue, "clock", "red", "#/orders?f=overdue", "orders_view"),
    kpi("بانتظار التوزيع", d.unassigned, "team", "gold", "#/orders?f=unassigned", "orders_view"),
    kpi("بانتظار المتابعة", d.counts.pendingFollowup, "followup", "violet", "#/followup", "followup"),
    kpi("تحتاج قطع غيار", d.counts.needsParts, "box", "blue", "#/orders?status=needs_parts", "orders_view"),
    kpi("لم تصل للفني بعد", d.unopened, "eye", "gold", "#/orders?f=unopened", "orders_view"),
    kpi("مواعيد اليوم", d.todayScheduled, "orders", "green", "#/orders?f=today", "orders_view"),
    kpi("اكتملت اليوم", d.completedToday, "archive", "blue", `#/archive?from=${todayStr}&to=${todayStr}`, "archive"));

  /* الرسم: آخر 14 يومًا */
  const total14 = d.last14.reduce((a, x) => a + x.n, 0);
  const chart = d.last14.length ? areaChart(d.last14, { onPick: can("archive") ? p => { location.hash = `#/archive?from=${p.d}&to=${p.d}`; } : null }) : empty("لا زيارات منجزة بعد", "ستظهر هنا حركة آخر 14 يومًا");

  /* قائمة «يحتاج انتباهك» مرتبة بالأولوية — كل بند يفتح القسم */
  const attn = [
    [d.overdue, "بلاغ متأخر أكثر من 24 ساعة", "clock", "red", "#/orders?f=overdue", "orders_view"],
    [d.unassigned, "بلاغ بانتظار التوزيع على فني", "team", "gold", "#/orders?f=unassigned", "orders_view"],
    [d.counts.pendingFollowup, "زيارة بانتظار الاعتماد", "followup", "violet", "#/followup", "followup"],
    [d.openComplaints, "شكوى مفتوحة", "complaint", "red", "#/complaints", "complaints"],
    [d.warehouse?.openRequests, "طلب مخزن مفتوح" + (d.warehouse?.lowStock ? ` · ${d.warehouse.lowStock} أصناف ناقصة` : ""), "store", "blue", "#/warehouse", "warehouse_view"],
    [d.pendingAdvances, "سلفة بانتظار المراجعة", "wallet", "violet", "#/finance", "finance_view"],
    [unreadChat, "رسالة غير مقروءة", "chat", "green", "#/chat", null],
  ].filter(([n, , , , , p]) => n > 0 && can(p));
  const feed = attn.length ? h("div", { class: "dk-feed" }, attn.map(([n, label, ico, tone, href], i) => { const b = h("b", { class: "num" }, "0"); countUp(b, n, { ms: 500 }); const a = h("a", { href, class: `feed-item ${tone}` }, h("span", { class: "fi-ico" }, icon(ico, 16)), b, h("span", { class: "fi-t" }, label), h("span", { class: "fi-go" }, icon("back", 14))); a.style.animationDelay = `${i * 45}ms`; return a; })) : h("div", { class: "dk-allgood" }, icon("check", 28), h("b", null, "كل شيء تحت السيطرة"), h("span", null, "لا توجد بنود تحتاج انتباهك الآن"));

  /* لوحة الفنيين */
  const techs = [...d.technicians].sort((a, b) => (b.doneToday - a.doneToday) || (b.open - a.open));
  const maxOpen = Math.max(1, ...techs.map(t => t.open + t.doneToday));
  const board = techs.length ? h("div", { class: "dk-board" }, techs.map((t, i) => h("div", { class: `board-row ${can("orders_view") ? "link" : ""}`, tabindex: 0, onClick: go(`#/orders?f=open&tech=${t.id}`), onKeydown: e => e.key === "Enter" && go(`#/orders?f=open&tech=${t.id}`)() },
    h("span", { class: "rank" }, i + 1),
    t.avatar_path ? h("img", { class: "board-av", src: `/api/accounts/${t.id}/avatar`, alt: "" }) : h("span", { class: "board-av" }, t.name.slice(0, 1)),
    h("div", { class: "board-main" }, h("b", null, t.name), h("span", { class: "dk-meter stack" }, (() => { const a = h("i", { class: "green" }); a.style.width = `${t.doneToday / maxOpen * 100}%`; const o = h("i", { class: "gold" }); o.style.width = `${t.open / maxOpen * 100}%`; return [a, o]; })())),
    h("div", { class: "board-n" }, can("archive") ? h("a", { href: `#/archive?tech=${t.id}&from=${today}&to=${today}`, class: "n green", title: "منجزة اليوم", onClick: e => e.stopPropagation() }, fmtNum(t.doneToday)) : h("span", { class: "n green" }, fmtNum(t.doneToday)), h("span", { class: "n gold", title: "مفتوحة" }, fmtNum(t.open)))))) : empty("لا يوجد فنيون", "أضف فنيين من المستخدمين");

  const hour = new Date().getHours(), hello = hour < 12 ? "صباح الخير" : hour < 18 ? "مساء الخير" : "مساء النور";
  root.replaceChildren(h("div", { class: "dk-page dash" },
    pageHead(new Date().toLocaleDateString("ar-EG", { weekday: "long", day: "numeric", month: "long" }), `${hello}، ${user.displayName.split(" ")[0]}`, "ما يحتاج قرارك الآن وحركة الفريق في مكان واحد", can("orders_manage") ? h("a", { class: "dk-btn gold", href: "#/orders?new=1" }, icon("plus", 15), "بلاغ جديد") : null),
    strip,
    h("div", { class: "dash-grid" },
      panel("الزيارات المنجزة — آخر 14 يومًا", chart, { sub: `${fmtNum(total14)} زيارة · اضغط أي نقطة لفتح الأرشيف`, cls: "span-2" }),
      panel("يحتاج انتباهك", feed, { sub: "مرتبة حسب الأولوية" }),
      panel("لوحة الفنيين اليوم", board, { sub: "منجزة (أخضر) · مفتوحة (ذهبي)", cls: "span-2" }),
      panel("اختصارات", h("div", { class: "dk-shortcuts" }, [["orders", "البلاغات", "#/orders", "orders_view"], ["archive", "الأرشيف", "#/archive", "archive"], ["store", "المخازن", "#/warehouse", "warehouse_view"], ["finance", "الحسابات", "#/finance", "finance_view"], ["chart", "التقارير", "#/reports", "reports"], ["chat", "المحادثات", "#/chat", null]].filter(x => can(x[3])).map(([i, l, href]) => h("a", { href }, icon(i, 18), l)))))));
}
