/* Golden Console — مكتبة مكوّنات سطح المكتب (علامات وتنسيقات خاصة بالتطبيق، لا تعتمد على أصناف الموقع).
   تعيد تصدير كل ما في ui.js (الاتصال بالـ API والصلاحيات والأدوات) وتستبدل عناصر العرض بنسخ سطح المكتب. */
import { h, icon, fmtNum } from "./ui.js";
export * from "./ui.js";

const SV = "http://www.w3.org/2000/svg";
export const svg = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(SV, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); kids.flat().forEach(k => k && e.append(k)); return e; };

/* ───── عدّاد متحرك للأرقام ───── */
export function countUp(el, to, { money = false, ms = 700 } = {}) {
  const fmt = v => money ? Number(v).toLocaleString("en-US", { maximumFractionDigits: 2 }) : fmtNum(Math.round(v));
  to = Number(to) || 0; if (matchMedia("(prefers-reduced-motion: reduce)").matches || to === 0) { el.textContent = fmt(to); return el; }
  const t0 = performance.now(); const step = t => { const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3); el.textContent = fmt(to * e); if (k < 1) requestAnimationFrame(step); }; requestAnimationFrame(step); return el;
}

/* ───── مكوّنات بسيطة ───── */
export const empty = (title, text) => h("div", { class: "dk-empty" }, icon("box", 30), h("b", null, title), text && h("span", null, text));
export const skeleton = (rows = 6) => h("div", { class: "dk-skel" }, Array.from({ length: rows }, (_, i) => h("i", { class: i % 3 === 2 ? "short" : "" })));
export const pill = (text, tone = "gray") => h("span", { class: `dk-pill ${tone}` }, text);
export const panel = (title, body, { sub, actions, cls = "" } = {}) => h("section", { class: `dk-panel ${cls}` }, (title || actions) && h("header", { class: "dk-panel-head" }, h("div", null, h("h3", null, title), sub && h("small", null, sub)), actions && h("div", { class: "dk-actions" }, actions)), h("div", { class: "dk-panel-body" }, body));
export const kv = (k, v, wide) => h("div", { class: wide ? "dk-kv wide" : "dk-kv" }, h("small", null, k), h("b", null, v == null || v === "" ? "—" : v));
export const rowItem = (label, value) => h("div", { class: "dk-row" }, h("span", null, label), h("b", { class: "num" }, value));

/** عنوان القسم: سطر مضغوط (عنوان + وصف + أزرار) */
export const pageHead = (eyebrow, title, sub, actions) => h("div", { class: "dk-phead" }, h("div", { class: "dk-phead-t" }, h("span", { class: "dk-eyebrow" }, eyebrow), h("h2", null, title), sub && h("p", null, sub)), actions && h("div", { class: "dk-actions" }, actions));

/** بطاقة مؤشر مع عدّ تصاعدي */
export const statTile = (label, value, ico, tone, isMoney) => { const n = h("strong", { class: "num" }, "0"); countUp(n, value, { money: isMoney }); return h("div", { class: `dk-kpi ${tone || "gold"}` }, h("span", { class: "dk-kpi-ico" }, icon(ico, 18)), h("div", null, h("small", null, label), n)); };

/** جدول بيانات كثيف: ترويسة ثابتة + فرز بالنقر على العنوان */
export function dataTable(heads, rows, { cls = "" } = {}) {
  const tbody = h("tbody", null, rows), table = h("table", { class: `dk-grid ${cls}` });
  const ths = heads.map((t, i) => (t instanceof Node || typeof t === "object" && t) ? h("th", null, t) : h("th", { class: t ? "sortable" : "", onClick: e => sortBy(i, e.currentTarget) }, t));
  let dir = 1, last = -1;
  function sortBy(i, th) {
    dir = last === i ? -dir : 1; last = i; ths.forEach(x => x.removeAttribute("data-sort")); th.dataset.sort = dir > 0 ? "asc" : "desc";
    const val = tr => (tr.children[i]?.textContent || "").trim(), num = s => Number(s.replace(/[^\d.\-]/g, ""));
    [...tbody.children].sort((a, b) => { const x = val(a), y = val(b), nx = num(x), ny = num(y); return (x !== "" && y !== "" && !Number.isNaN(nx) && !Number.isNaN(ny) && /\d/.test(x) && /\d/.test(y) ? nx - ny : x.localeCompare(y, "ar")) * dir; }).forEach(r => tbody.append(r));
  }
  table.append(h("thead", null, h("tr", null, ths)), tbody);
  return h("div", { class: "dk-gridwrap" }, table);
}

/** تبويبات بخط سفلي منزلق */
export function tabs(defs, initial, { vertical = false } = {}) {
  const box = h("div", { class: "dk-tabbody" }), ink = h("i", { class: "dk-ink" });
  const bar = h("div", { class: `dk-tabs ${vertical ? "v" : ""}`, role: "tablist" }, defs.map(d => h("button", { type: "button", role: "tab", "data-id": d.id, onClick: () => open(d.id) }, d.label)), ink);
  const place = () => { const a = bar.querySelector(".on"); if (!a) return; if (vertical) { ink.style.transform = `translateY(${a.offsetTop}px)`; ink.style.height = `${a.offsetHeight}px`; } else { ink.style.transform = `translateX(${a.offsetLeft}px)`; ink.style.width = `${a.offsetWidth}px`; } };
  let seq = 0;
  async function open(id) {
    const d = defs.find(x => x.id === id) || defs[0], my = ++seq;
    bar.querySelectorAll("button").forEach(c => { const on = c.dataset.id === d.id; c.classList.toggle("on", on); c.setAttribute("aria-selected", on); });
    place(); box.replaceChildren(skeleton());
    try { const tmp = h("div", { class: "dk-tabpane" }); await d.render(tmp); if (my === seq) box.replaceChildren(tmp); } catch (e) { if (my === seq) box.replaceChildren(h("div", { class: "form-error" }, e.message)); }
  }
  open(initial || defs[0].id); requestAnimationFrame(() => requestAnimationFrame(place));
  return h("div", { class: `dk-tabwrap ${vertical ? "v" : ""}` }, bar, box);
}

/** تقسيم رئيسي/تفاصيل: ترجع { el, list, pane, openPane(node), closePane() } */
export function split({ listCls = "", paneW = 420 } = {}) {
  const list = h("div", { class: `dk-split-list ${listCls}` }), pane = h("aside", { class: "dk-split-pane", "aria-hidden": "true" }), el = h("div", { class: "dk-split" }, list, pane);
  el.style.setProperty("--pane-w", `${paneW}px`);
  return { el, list, pane, openPane(node) { pane.replaceChildren(node); el.classList.add("has-pane"); pane.setAttribute("aria-hidden", "false"); }, closePane() { el.classList.remove("has-pane"); pane.setAttribute("aria-hidden", "true"); } };
}
export const paneHead = (title, sub, onClose, ...extra) => h("header", { class: "dk-pane-head" }, h("div", null, sub && h("small", null, sub), h("h3", null, title)), h("span", { class: "dk-grow" }), extra, h("button", { class: "dk-iconbtn", type: "button", title: "إغلاق (Esc)", onClick: onClose }, icon("x", 16)));

/** مفتاح مقسّم (Segmented control) */
export function seg(options, value, onChange) {
  const bar = h("div", { class: "dk-seg", role: "tablist" }, options.map(([v, l]) => h("button", { type: "button", "data-v": v, class: v === value ? "on" : "", onClick: () => { bar.querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.v === String(v))); onChange(v); } }, l)));
  return bar;
}

/** قائمة سياقية عند الضغط بالزر الأيمن */
export function ctxMenu(x, y, items) {
  document.querySelectorAll(".dk-ctx").forEach(n => n.remove());
  const m = h("div", { class: "dk-ctx", role: "menu" }, items.map(it => it === "-" ? h("hr") : h("button", { type: "button", role: "menuitem", class: it.cls || "", disabled: it.disabled, onClick: () => { close(); it.run(); } }, it.icon && icon(it.icon, 15), it.label)));
  document.body.append(m); const w = m.offsetWidth, hh = m.offsetHeight;
  m.style.left = `${Math.max(6, Math.min(innerWidth - w - 6, x))}px`; m.style.top = `${Math.max(6, Math.min(innerHeight - hh - 6, y))}px`;
  const close = () => { m.remove(); removeEventListener("pointerdown", away, true); removeEventListener("keydown", key, true); removeEventListener("blur", close); };
  const away = e => { if (!m.contains(e.target)) close(); }, key = e => { if (e.key === "Escape") close(); };
  setTimeout(() => { addEventListener("pointerdown", away, true); addEventListener("keydown", key, true); addEventListener("blur", close); }, 0);
  return close;
}

/** رسم مساحي صغير (sparkline / area) بـ SVG من سلسلة قيم */
export function areaChart(points, { w = 560, h: hh = 170, onPick, href } = {}) {
  const max = Math.max(1, ...points.map(p => p.n)), pad = 18, step = points.length > 1 ? (w - pad * 2) / (points.length - 1) : 0;
  const xy = points.map((p, i) => [pad + i * step, hh - 26 - (p.n / max) * (hh - 56)]);
  const line = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const area = xy.length ? `${line} L${xy.at(-1)[0].toFixed(1)} ${hh - 26} L${xy[0][0].toFixed(1)} ${hh - 26} Z` : "";
  const tip = h("div", { class: "dk-tip", hidden: true });
  const s = svg("svg", { viewBox: `0 0 ${w} ${hh}`, class: "dk-area", role: "img", "aria-label": "الزيارات المنجزة" },
    svg("defs", {}, svg("linearGradient", { id: "dkg", x1: 0, x2: 0, y1: 0, y2: 1 }, svg("stop", { offset: "0", "stop-color": "currentColor", "stop-opacity": ".35" }), svg("stop", { offset: "1", "stop-color": "currentColor", "stop-opacity": "0" }))),
    ...[0.25, 0.5, 0.75, 1].map(f => svg("line", { x1: pad, x2: w - pad, y1: hh - 26 - f * (hh - 56), y2: hh - 26 - f * (hh - 56), class: "grid" })),
    area && svg("path", { d: area, fill: "url(#dkg)" }), line && svg("path", { d: line, class: "ln", pathLength: 1 }),
    ...xy.map(([x, y], i) => { const g = svg("g", { class: "pt", tabindex: onPick ? 0 : -1 }, svg("circle", { cx: x, cy: y, r: 9, class: "hit" }), svg("circle", { cx: x, cy: y, r: 3.5 }), svg("text", { x, y: hh - 8, class: "lbl" }, `${points[i].d.slice(8)}/${points[i].d.slice(5, 7)}`));
      const show = () => { tip.hidden = false; tip.textContent = `${points[i].d} · ${fmtNum(points[i].n)} زيارة`; tip.style.left = `${(x / w) * 100}%`; tip.style.top = `${(y / hh) * 100}%`; }; g.addEventListener("pointerenter", show); g.addEventListener("focus", show); g.addEventListener("pointerleave", () => tip.hidden = true);
      if (onPick) { g.addEventListener("click", () => onPick(points[i])); g.addEventListener("keydown", e => e.key === "Enter" && onPick(points[i])); g.classList.add("click"); } return g; }));
  return h("div", { class: "dk-areawrap" }, s, tip);
}
export const bar = (value, max, tone = "gold") => { const i = h("i", { class: tone }); i.style.width = `${Math.max(2, Math.min(100, max ? value / max * 100 : 0))}%`; return h("span", { class: "dk-meter" }, i); };

/** اختصارات لوحة المفاتيح الخاصة بالقسم: تعمل على مستوى المستند وتُزال تلقائيًا عند مغادرة القسم */
export function pageKeys(root, fn) { const f = e => { if (!root.isConnected) { document.removeEventListener("keydown", f); return; } fn(e); }; document.addEventListener("keydown", f); }

/** مفتاح مُطبَّع بغض النظر عن لغة الكيبورد (عربي/إنجليزي): يعتمد على موضع الزر الفعلي (e.code) */
export function kk(e) {
  const c = e.code || "";
  if (/^Key[A-Z]$/.test(c)) return c.slice(3).toLowerCase();
  if (/^(Digit|Numpad)[0-9]$/.test(c)) return c.slice(-1);
  if (c === "Slash") return "/"; if (c === "Space") return " ";
  return (e.key || "").toLowerCase();
}
