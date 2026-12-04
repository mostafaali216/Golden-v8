/* منتقي تاريخ وقوائم اختيار مخصّصة (بديل عن نافذة المتصفح/أندرويد الأصلية) — الألوان من متغيرات كل تطبيق */
import { h } from "./ui.js";

const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const DAYS = ["س", "ح", "ن", "ث", "ر", "خ", "ج"]; /* الأسبوع يبدأ السبت */
const p2 = n => String(n).padStart(2, "0"), iso = (y, m, d) => `${y}-${p2(m + 1)}-${p2(d)}`;
const isMobile = () => window.innerWidth <= 700 || document.documentElement.classList.contains("gg");
const svgNS = "http://www.w3.org/2000/svg";
const chev = (d = "m6 9 6 6 6-6") => { const s = document.createElementNS(svgNS, "svg"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("class", "gp-ic"); s.setAttribute("aria-hidden", "true"); const p = document.createElementNS(svgNS, "path"); p.setAttribute("d", d); s.append(p); return s; };

let active = null;
function closeActive() { active?.close(); }
function mount(content, anchor, cls) {
  closeActive();
  const mobile = isMobile();
  const pop = h("div", { class: `gp-pop ${cls}`, role: "dialog" }, content);
  const ov = h("div", { class: `gp-ov ${mobile ? "sheet" : ""}`, onMousedown: e => { if (e.target === ov) close(); } }, pop);
  const onKey = e => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
  function close() { if (active?.ov !== ov) return; ov.remove(); document.removeEventListener("keydown", onKey, true); window.removeEventListener("resize", close); active = null; anchor?.focus?.({ preventScroll: true }); }
  document.body.append(ov); document.addEventListener("keydown", onKey, true); window.addEventListener("resize", close);
  if (!mobile && anchor) {
    const r = anchor.getBoundingClientRect(), w = Math.max(pop.offsetWidth, cls === "gp-list" ? r.width : 0), H = pop.offsetHeight;
    pop.style.setProperty("min-width", `${r.width}px`);
    let top = r.bottom + 6; if (top + H > window.innerHeight - 8) top = Math.max(8, r.top - H - 6);
    let left = document.dir === "rtl" || getComputedStyle(document.documentElement).direction === "rtl" ? r.right - w : r.left; left = Math.min(Math.max(8, left), window.innerWidth - w - 8);
    pop.style.setProperty("top", `${top}px`); pop.style.setProperty("left", `${left}px`);
  }
  active = { ov, close }; return { close, pop };
}

/* ───── التقويم ───── */
function openCalendar(input) {
  if (input.disabled) return;
  const month = input.dataset.gpKind === "month", cur = String(input.value || "");
  const now = new Date(), tY = now.getFullYear(), tM = now.getMonth(), tD = now.getDate();
  const m0 = cur.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/);
  let y = m0 ? +m0[1] : tY, m = m0 ? +m0[2] - 1 : tM, view = month ? "months" : "days";
  const min = input.getAttribute("min") || "", max = input.getAttribute("max") || "";
  const body = h("div", { class: "gp-body" }), title = h("button", { type: "button", class: "gp-title" });
  const nav = dir => { if (view === "days") { m += dir; if (m < 0) { m = 11; y--; } else if (m > 11) { m = 0; y++; } } else if (view === "months") y += dir; else y += dir * 12; draw(); };
  const head = h("div", { class: "gp-head" }, h("button", { type: "button", class: "gp-nav", "aria-label": "السابق", onClick: () => nav(-1) }, chev("m9 6 6 6-6 6")), title, h("button", { type: "button", class: "gp-nav", "aria-label": "التالي", onClick: () => nav(1) }, chev("m15 6-6 6 6 6")));
  const set = v => { input.value = v; input.dispatchEvent(new Event("input", { bubbles: true })); input.dispatchEvent(new Event("change", { bubbles: true })); pop.close(); };
  const foot = h("div", { class: "gp-foot" }, h("button", { type: "button", class: "gp-link", onClick: () => set(month ? `${tY}-${p2(tM + 1)}` : iso(tY, tM, tD)) }, month ? "هذا الشهر" : "اليوم"), !input.required && h("button", { type: "button", class: "gp-link mute", onClick: () => set("") }, "مسح"), h("span", { class: "grow" }), h("button", { type: "button", class: "gp-link", onClick: () => pop.close() }, "إغلاق"));
  const pop = mount(h("div", { class: "gp-cal" }, h("span", { class: "gp-grab" }), head, body, foot), input, "gp-calwrap");
  function draw() {
    if (view === "days") {
      title.textContent = `${MONTHS[m]} ${y}`;
      const first = (new Date(y, m, 1).getDay() + 1) % 7, n = new Date(y, m + 1, 0).getDate(), cells = [];
      DAYS.forEach(d => cells.push(h("span", { class: "gp-wd" }, d)));
      for (let i = 0; i < first; i++) cells.push(h("span"));
      for (let d = 1; d <= n; d++) { const v = iso(y, m, d), off = (min && v < min) || (max && v > max); cells.push(h("button", { type: "button", class: `gp-day${v === cur ? " sel" : ""}${y === tY && m === tM && d === tD ? " today" : ""}`, disabled: off, onClick: () => set(v) }, String(d))); }
      body.replaceChildren(h("div", { class: "gp-grid" }, cells));
    } else if (view === "months") {
      title.textContent = String(y);
      body.replaceChildren(h("div", { class: "gp-grid3" }, MONTHS.map((nm, i) => h("button", { type: "button", class: `gp-cell${month && cur === `${y}-${p2(i + 1)}` ? " sel" : ""}${y === tY && i === tM ? " today" : ""}`, onClick: () => { if (month) set(`${y}-${p2(i + 1)}`); else { m = i; view = "days"; draw(); } } }, nm))));
    } else {
      const s = y - (y % 12); title.textContent = `${s} – ${s + 11}`;
      body.replaceChildren(h("div", { class: "gp-grid3" }, Array.from({ length: 12 }, (_, i) => s + i).map(yy => h("button", { type: "button", class: `gp-cell${yy === y ? " sel" : ""}${yy === tY ? " today" : ""}`, onClick: () => { y = yy; view = "months"; draw(); } }, String(yy)))));
    }
  }
  title.onclick = () => { view = view === "days" ? "months" : view === "months" ? "years" : "years"; draw(); };
  draw();
}
function upgradeDate(el) {
  if (el.__gp) return; el.__gp = 1;
  el.dataset.gpKind = el.type; el.type = "text"; el.readOnly = true; el.classList.add("gp-date");
  el.setAttribute("inputmode", "none"); el.setAttribute("autocomplete", "off"); el.setAttribute("dir", "ltr"); if (!el.placeholder) el.placeholder = el.dataset.gpKind === "month" ? "اختر الشهر" : "اختر التاريخ";
  el.addEventListener("click", () => openCalendar(el));
  el.addEventListener("keydown", e => { if (["Enter", " ", "ArrowDown"].includes(e.key)) { e.preventDefault(); openCalendar(el); } });
}

/* ───── قائمة الاختيار ───── */
const vd = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value"), sd = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "selectedIndex");
function labelOf(sel) { const f = sel.closest(".field"); return (f?.querySelector(".field-label")?.textContent || sel.getAttribute("aria-label") || "").trim(); }
function upgradeSelect(sel) {
  if (sel.__gp || sel.multiple || sel.size > 1 || sel.hasAttribute("data-native")) return; sel.__gp = 1;
  const val = h("span", { class: "gp-val" }), btn = h("button", { type: "button", class: "gp-select", "aria-haspopup": "listbox" }, val, chev());
  const cs = getComputedStyle(sel);
  if (cs.flexGrow !== "0" || cs.flexBasis !== "auto") btn.style.setProperty("flex", `${cs.flexGrow} ${cs.flexShrink} ${cs.flexBasis}`);
  if (cs.minWidth !== "0px" && cs.minWidth !== "auto") btn.style.setProperty("min-width", cs.minWidth);
  const refresh = () => {
    const o = sel.options[sel.selectedIndex]; val.textContent = o ? o.textContent.trim() : ""; btn.classList.toggle("gp-ph", !o || o.value === "");
    btn.disabled = sel.disabled; btn.hidden = sel.hidden || sel.style.display === "none"; btn.classList.toggle("invalid", sel.classList.contains("invalid"));
  };
  Object.defineProperty(sel, "value", { configurable: true, get() { return vd.get.call(this); }, set(v) { vd.set.call(this, v); refresh(); } });
  Object.defineProperty(sel, "selectedIndex", { configurable: true, get() { return sd.get.call(this); }, set(v) { sd.set.call(this, v); refresh(); } });
  sel.classList.add("gp-native"); sel.tabIndex = -1; sel.before(btn); refresh();
  new MutationObserver(refresh).observe(sel, { childList: true, subtree: true, attributes: true, characterData: true });
  sel.addEventListener("change", refresh);
  btn.addEventListener("click", () => { if (!sel.disabled) openList(sel, btn); });
}
function openList(sel, btn) {
  const opts = [...sel.querySelectorAll("option")], many = opts.length > 7, ttl = labelOf(sel);
  const search = many ? h("input", { class: "gp-search", type: "search", placeholder: "بحث…", autocomplete: "off" }) : null;
  const list = h("div", { class: "gp-opts", role: "listbox" });
  const choose = o => { sel.selectedIndex = o.index; sel.dispatchEvent(new Event("input", { bubbles: true })); sel.dispatchEvent(new Event("change", { bubbles: true })); pop.close(); };
  const draw = () => {
    const t = (search?.value || "").trim().toLowerCase(); let lastGroup = null, any = false; const rows = [];
    for (const o of opts) {
      const txt = o.textContent.trim(); if (t && !txt.toLowerCase().includes(t)) continue; any = true;
      const g = o.parentElement?.tagName === "OPTGROUP" ? o.parentElement.label : null; if (g && g !== lastGroup) rows.push(h("div", { class: "gp-group" }, g)); lastGroup = g;
      rows.push(h("button", { type: "button", role: "option", class: `gp-opt${o.selected ? " sel" : ""}${o.value === "" ? " ph" : ""}`, disabled: o.disabled, "aria-selected": o.selected ? "true" : "false", onClick: () => choose(o) }, h("span", null, txt), o.selected && chev("m5 12 5 5 9-10")));
    }
    list.replaceChildren(...(any ? rows : [h("div", { class: "gp-none" }, "لا نتائج")]));
  };
  const pop = mount(h("div", { class: "gp-listbox" }, h("span", { class: "gp-grab" }), ttl ? h("div", { class: "gp-ttl" }, ttl) : null, search, list), btn, "gp-list");
  draw(); search?.addEventListener("input", draw);
  list.querySelector(".gp-opt.sel")?.scrollIntoView({ block: "center" });
  pop.pop.addEventListener("keydown", e => { if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return; e.preventDefault(); const items = [...list.querySelectorAll(".gp-opt:not(:disabled)")], i = items.indexOf(document.activeElement); items[Math.min(items.length - 1, Math.max(0, i + (e.key === "ArrowDown" ? 1 : -1)))]?.focus(); });
  if (search && !isMobile()) search.focus();
}

const scan = root => { if (root.nodeType !== 1) return; const q = (s, f) => { if (root.matches?.(s)) f(root); root.querySelectorAll?.(s).forEach(f); }; q("input[type=date],input[type=month]", upgradeDate); q("select", upgradeSelect); };
export function initPickers() {
  if (window.__gpInit) return; window.__gpInit = 1;
  scan(document.body);
  new MutationObserver(ms => { for (const m of ms) m.addedNodes.forEach(scan); }).observe(document.body, { childList: true, subtree: true });
}
