/* Golden Go UI kit — مكونات أصلية للتطبيق (لا تعتمد على أصناف الموقع) */
import { h, icon, api, toast, fmtNum } from "./ui.js";

export { h, icon, api, toast, fmtNum };
export const buzz = (ms = 8) => { try { navigator.vibrate?.(ms); } catch {} };

/* ───── أيقونات duotone ───── */
const NS = "http://www.w3.org/2000/svg";
export const GI = {
  home: ["M4 11 12 4l8 7v8a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z", "M4 11 12 4l8 7v8a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM9.5 20v-5.5h5V20"],
  orders: ["M6 5h12a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z", "M6 5h12a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM9 3h6v3H9zM8.5 13l2.2 2.2 4.3-4.4"],
  chat: ["M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H10l-4 4v-4a2 2 0 0 1-2-2z", "M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H10l-4 4v-4a2 2 0 0 1-2-2zM8 8.5h8M8 11.8h5"],
  more: ["M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z", "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"],
  visits: ["M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z", "M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 9.5h16M8 2.5v3M16 2.5v3M9 15.2l2 2 4-4.2"],
  done: ["M4 9h16v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z", "M3 4h18v5H3zM4 9h16v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM10 13h4"],
  user: ["M12 3.5a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM5 20.5a7 7 0 0 1 14 0z", "M12 3.5a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM5 20.5a7 7 0 0 1 14 0z"],
  dashboard: ["M4 20v-8h4v8zM10 20V4h4v16zM16 20v-6h4v6z", "M4 20v-8h4v8zM10 20V4h4v16zM16 20v-6h4v6zM3 20.5h18"],
  followup: ["M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18z", "M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM8 12.4l3 3 5-6"],
  archive: ["M4 9h16v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z", "M3 4h18v5H3zM4 9h16v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM10 13h4"],
  complaint: ["M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H10l-4 4v-4a2 2 0 0 1-2-2z", "M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H10l-4 4v-4a2 2 0 0 1-2-2zM12 7v3.6M12 13.2h.01"],
  store: ["M4 9l1.5-5h13L20 9v11H4z", "M4 9l1.5-5h13L20 9v11H4zM4 9h16M9.5 20v-6h5v6"],
  finance: ["M3 9h18v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z", "M3 9V7a2 2 0 0 1 2-2h12v4M3 9h18v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM16 14.5h2"],
  reports: ["M12 3a9 9 0 1 0 9 9h-9z", "M12 3a9 9 0 1 0 9 9h-9zM15 3.5A9 9 0 0 1 20.5 9H15z"],
  team: ["M9 4a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zM2.5 20a6.5 6.5 0 0 1 13 0z", "M9 4a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zM2.5 20a6.5 6.5 0 0 1 13 0zM16.5 4.4a3.5 3.5 0 0 1 0 6.2M18 14.2A6.5 6.5 0 0 1 21.5 20"],
  settings: ["M9 5.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM20 18.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z", "M9 5.5h11M4 5.5h-.5M4 18.5h11M20 18.5h.5M9 5.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM20 18.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM4 12h16"],
  bell: ["M6 9a6 6 0 0 1 12 0c0 6 2 8 2 8H4s2-2 2-8z", "M6 9a6 6 0 0 1 12 0c0 6 2 8 2 8H4s2-2 2-8zM10 20.5a2 2 0 0 0 4 0"],
  refresh: [null, "M20 11a8 8 0 0 0-14.5-3.5M4 4v4h4M4 13a8 8 0 0 0 14.5 3.5M20 20v-4h-4"],
  logout: [null, "M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M15 8l4 4-4 4M19 12H9"],
  camera: ["M4 8h3l1.6-2.5h6.8L17 8h3v11H4z", "M4 8h3l1.6-2.5h6.8L17 8h3v11H4zM12 16.5a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4z"],
  phone: ["M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z", "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z"],
  pin: ["M12 21s-7-6-7-11a7 7 0 1 1 14 0c0 5-7 11-7 11z", "M12 21s-7-6-7-11a7 7 0 1 1 14 0c0 5-7 11-7 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z"],
  userfield: [null, "M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM5 20a7 7 0 0 1 14 0"], eye: [null, "M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12zM12 14.7a2.7 2.7 0 1 0 0-5.4 2.7 2.7 0 0 0 0 5.4z"],
  server: ["M4 4h16v6H4zM4 14h16v6H4z", "M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01"], wifioff: [null, "M3 3l18 18M8.5 16.4a5 5 0 0 1 7 0M5 12.8a10 10 0 0 1 3-2M19 12.8a10 10 0 0 0-6.5-3.7M2 9a15 15 0 0 1 4.5-2.8M22 9a15 15 0 0 0-8.2-3.9M12 20h.01"],
  plus: [null, "M12 5v14M5 12h14"], x: [null, "M6 6l12 12M18 6 6 18"], check: [null, "m5 12.5 4.5 4.5L19 7.5"], back: [null, "m15 5-7 7 7 7"], chev: [null, "m9 5 7 7-7 7"],
  sun: ["M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z", "M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"],
  moon: [null, "M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"],
  contrast: ["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", "M12 3v18"],
  search: [null, "m21 21-4.3-4.3M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15z"], filter: [null, "M4 6h16M7 12h10M10 18h4"], clock: ["M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18z", "M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 7v5l3 2"],
  box: ["M3 8l9-5 9 5v8l-9 5-9-5z", "M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8"], alert: ["M12 4 2.5 19.5h19z", "M12 4 2.5 19.5h19zM12 10v4M12 17h.01"], download: [null, "M12 4v11m-5-4 5 5 5-5M5 20h14"], upload: [null, "M12 16V5m-5 4 5-5 5 5M5 20h14"],
  trash: [null, "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"], edit: [null, "M4 20h4L19 9l-4-4L4 16zM13 7l4 4"], send: ["M21 3 3 10.5l7 2.5 2.5 7z", "M21 3 3 10.5l7 2.5 2.5 7zM10 13l11-10"], wa: ["M4 20l1.3-4.2A8 8 0 1 1 8.4 19z", "M4 20l1.3-4.2A8 8 0 1 1 8.4 19zM9 9c0 3 3 6 6 6l1-1.5-2-1-1 .8a4 4 0 0 1-2-2l.8-1-1-2z"],
  cash: ["M3 6h18v12H3z", "M3 6h18v12H3zM12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM6 9v.01M18 15v.01"], wrench: [null, "M14.7 6.3a4 4 0 0 0 5 5L21 12.6 12.6 21a2.1 2.1 0 0 1-3-3L18 9.6zM8 8 4 4"],
  star: ["M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z", "M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"], lock: ["M5 11h14v9H5z", "M5 11h14v9H5zM8 11V8a4 4 0 0 1 8 0v3"], link: [null, "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1"],
  info: ["M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18z", "M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 11v5M12 8h.01"], image: ["M3 5h18v14H3z", "M3 5h18v14H3zM8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM21 16l-5-5-8 8"],
};
export function gi(name, size = 22) {
  const [fill, line] = GI[name] || GI.more; const s = document.createElementNS(NS, "svg");
  s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("width", size); s.setAttribute("height", size); s.setAttribute("aria-hidden", "true"); s.setAttribute("class", "gi");
  if (fill) { const f = document.createElementNS(NS, "path"); f.setAttribute("d", fill); f.setAttribute("class", "gi-fill"); s.append(f); }
  const l = document.createElementNS(NS, "path"); l.setAttribute("d", line); l.setAttribute("class", "gi-line"); s.append(l); return s;
}

/* ───── الأوراق السفلية (مكدّس واحد مشترك مع زر الرجوع) ───── */
export const sheets = [];
export function openSheet({ title, subtitle, body, footer, tall = false, onClose } = {}) {
  let closed = false;
  const ctl = { close, body: null, box: null };
  function close() {
    if (closed) return; closed = true; const i = sheets.indexOf(ctl); if (i >= 0) sheets.splice(i, 1);
    box.classList.add("out"); back.classList.add("out"); setTimeout(() => { wrap.remove(); document.body.classList.toggle("gg-sheet-open", sheets.length > 0); }, 230); onClose?.();
  }
  const handle = h("div", { class: "gg-sheet-handle", "aria-hidden": "true" });
  const bodyEl = h("div", { class: "gg-sheet-body gk-sheet-body" }, body);
  const box = h("div", { class: `gg-sheet gk-sheet ${tall ? "tall" : ""}`, role: "dialog", "aria-modal": "true", "aria-label": title || "نافذة" }, handle,
    title && h("div", { class: "gk-sheet-head" }, h("div", null, subtitle && h("small", null, subtitle), h("h3", null, title)), h("button", { class: "gg-icon-btn sm", type: "button", "aria-label": "إغلاق", onClick: close }, gi("x", 20))), bodyEl, footer && h("div", { class: "gk-sheet-foot" }, footer));
  const back = h("div", { class: "gg-sheet-back", onClick: close });
  const wrap = h("div", { class: "gg-sheet-wrap" }, back, box);
  let y0 = null, dy = 0;
  handle.addEventListener("touchstart", e => { y0 = e.touches[0].clientY; dy = 0; box.classList.add("drag"); }, { passive: true });
  handle.addEventListener("touchmove", e => { if (y0 == null) return; dy = Math.max(0, e.touches[0].clientY - y0); box.style.transform = `translateY(${dy}px)`; }, { passive: true });
  handle.addEventListener("touchend", () => { box.classList.remove("drag"); if (dy > 90) close(); else box.style.transform = ""; y0 = null; });
  ctl.body = bodyEl; ctl.box = box; sheets.push(ctl); document.body.append(wrap); document.body.classList.add("gg-sheet-open"); buzz(6);
  return ctl;
}
export function confirmSheet(message, { okText = "تأكيد", danger = false, title = "تأكيد الإجراء" } = {}) {
  return new Promise(res => {
    let done = false; const fin = v => { if (done) return; done = true; s.close(); res(v); };
    const s = openSheet({ title, body: h("p", { class: "gk-confirm" }, message), onClose: () => { if (!done) { done = true; res(false); } },
      footer: [h("button", { class: "gk-btn ghost", type: "button", onClick: () => fin(false) }, "إلغاء"), h("button", { class: `gk-btn ${danger ? "danger" : "gold"}`, type: "button", onClick: () => fin(true) }, okText)] });
  });
}

/* ───── عناصر أساسية ───── */
export const btn = (label, kind = "", onClick, ico) => h("button", { class: `gk-btn ${kind}`, type: "button", onClick }, ico && gi(ico, 19), label);
export const pill = (text, tone = "gray") => h("span", { class: `gk-pill ${tone}` }, text);
export const field = (label, input, hint) => h("label", { class: "gk-field" }, h("span", null, label), input, hint && h("small", null, hint));
export const errBox = () => h("div", { class: "gk-err", hidden: true });
export const showErr = (box, msg) => { box.textContent = msg; box.hidden = false; box.scrollIntoView?.({ block: "nearest", behavior: "smooth" }); buzz([14, 30, 14]); };
export const empty = (title, text, ico = "box") => h("div", { class: "gk-empty" }, h("span", { class: "gk-empty-ico" }, gi(ico, 34)), h("b", null, title), text && h("small", null, text));
export const skel = (n = 4, tall = false) => h("div", { class: "gk-skels" }, Array.from({ length: n }, () => h("div", { class: `gk-skel ${tall ? "tall" : ""}` })));
export const toggle = (checked, onChange) => { const i = h("input", { type: "checkbox", checked: !!checked, onChange: e => onChange?.(e.currentTarget.checked, e.currentTarget) }); return h("label", { class: "gk-switch" }, i, h("i")); };
export const chips = (defs, value, onPick) => {
  const box = h("div", { class: "gk-chips", role: "tablist" }, defs.map(([v, l]) => h("button", { class: `gk-chip ${v === value ? "on" : ""}`, type: "button", role: "tab", "data-v": v, onClick: e => { box.querySelectorAll(".gk-chip").forEach(c => c.classList.toggle("on", c === e.currentTarget)); e.currentTarget.scrollIntoView?.({ inline: "center", block: "nearest", behavior: "smooth" }); buzz(5); onPick(v); } }, l)));
  return box;
};
export const group = (title, ...rows) => h("section", { class: "gk-group" }, title && h("h4", null, title), h("div", { class: "gk-group-body" }, rows));
export const row = ({ title, sub, lead, trail, onClick, tone }) => h(onClick ? "button" : "div", { class: `gk-row ${tone || ""}`, type: onClick ? "button" : undefined, onClick }, lead && h("span", { class: "gk-row-lead" }, lead), h("span", { class: "gk-row-main" }, h("b", null, title), sub && h("small", null, sub)), trail && h("span", { class: "gk-row-trail" }, trail), onClick && h("span", { class: "gk-row-chev" }, gi("chev", 18)));
export const kv = (k, v) => h("div", { class: "gk-kv" }, h("small", null, k), h("b", null, v == null || v === "" ? "—" : v));
export const fab = (label, ico, onClick) => h("button", { class: "gk-fab", type: "button", onClick: () => { buzz(10); onClick(); } }, gi(ico, 22), h("span", null, label));
export const topActions = (...a) => h("div", { class: "gk-actions" }, a);
export const page = (...kids) => h("div", { class: "gk-page" }, kids);
export const searchBox = (ph, onInput, value = "") => { const i = h("input", { type: "search", placeholder: ph, "aria-label": ph, value }); let t; i.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => onInput(i.value.trim()), 300); }); return h("label", { class: "gk-search" }, gi("search", 20), i); };

/* حركات: دخول متتابع + عدّ تصاعدي */
export function stagger(container, sel = ":scope > *") { Array.from(container.querySelectorAll(sel)).slice(0, 24).forEach((el, i) => { el.classList.add("gk-in"); el.style.setProperty("--i", i); }); return container; }
export function countUp(node, to, { ms = 800, fmt = fmtNum } = {}) {
  const end = Number(to) || 0; if (matchMedia("(prefers-reduced-motion:reduce)").matches || end === 0) { node.textContent = fmt(end); return node; }
  const t0 = performance.now(); const tick = t => { const p = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - p, 3); node.textContent = fmt(Math.round(end * e)); if (p < 1) requestAnimationFrame(tick); }; requestAnimationFrame(tick); return node;
}
export function ring(pct, { size = 64, label = "", tone = "" } = {}) { const r = h("div", { class: `gk-ring ${tone}`, style: `--p:${Math.max(0, Math.min(100, pct))};--s:${size}px` }, h("span", null, label)); return r; }

/* صف قابل للسحب: يكشف أزرار إجراء حقيقية (يراعي RTL) · واحد مفتوح فقط · قبضة ظاهرة */
let openSwipe = null;
export function swipeRow(content, actions) {
  const rtl = getComputedStyle(document.documentElement).direction === "rtl", sign = rtl ? 1 : -1, AW = 62, W = AW * actions.length;
  const back = h("div", { class: "gk-swipe-back", style: `--aw:${AW}px` }, actions.map(a => h("button", { class: `gk-swipe-act ${a.tone || ""}`, type: "button", "aria-label": a.label, onClick: e => { e.stopPropagation(); reset(); buzz(10); a.run(); } }, gi(a.icon, 22), h("span", null, a.label))));
  const grip = h("button", { class: "gk-swipe-grip", type: "button", "aria-label": "إجراءات سريعة", onClick: e => { e.stopPropagation(); open ? reset() : show(); } }, h("i"), h("i"), h("i"));
  content.append(grip);
  const wrap = h("div", { class: "gk-swipe" }, back, content);
  let x0 = null, y0 = null, dx = 0, open = false, lock = null;
  const set = v => { content.style.transform = v ? `translateX(${sign * v}px)` : ""; };
  function show() { if (openSwipe && openSwipe !== wrap) openSwipe.reset(); open = true; openSwipe = wrap; wrap.classList.add("is-open"); content.classList.remove("drag"); set(W); buzz(8); }
  function reset() { open = false; if (openSwipe === wrap) openSwipe = null; wrap.classList.remove("is-open"); content.classList.remove("drag"); set(0); }
  wrap.addEventListener("touchstart", e => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; lock = null; if (openSwipe && openSwipe !== wrap) openSwipe.reset(); }, { passive: true });
  wrap.addEventListener("touchmove", e => { if (x0 == null) return; const mx = (e.touches[0].clientX - x0) * sign, my = e.touches[0].clientY - y0; if (lock == null && Math.abs(mx) + Math.abs(my) > 8) lock = Math.abs(mx) > Math.abs(my) * 1.2 ? "x" : "y"; if (lock !== "x") return; content.classList.add("drag"); dx = Math.max(-8, Math.min(W + 14, (open ? W : 0) + mx)); set(dx); }, { passive: true });
  wrap.addEventListener("touchend", () => { if (lock === "x") { content.classList.remove("drag"); (open ? dx > W * .6 : dx > W * .3) ? show() : reset(); } x0 = null; });
  wrap.addEventListener("touchcancel", () => { if (lock === "x") (dx > W * .4 ? show : reset)(); x0 = null; });
  content.addEventListener("click", e => { if (open) { e.stopPropagation(); e.preventDefault(); reset(); } }, true);
  wrap.reset = reset; return wrap;
}
export const wa = (phone, text) => { const d = String(phone || "").replace(/\D/g, ""); const n = d.startsWith("0") ? "20" + d.slice(1) : d; return n ? `https://wa.me/${n}?text=${encodeURIComponent(text || "")}` : null; };
export const money = n => Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
export const cairoToday = () => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()).map(x => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}`; };
export const thisMonth = () => cairoToday().slice(0, 7);
export const shortDate = v => v ? new Date(String(v).includes("T") || String(v).includes("Z") ? v : String(v).replace(" ", "T") + "Z").toLocaleDateString("ar-EG-u-nu-latn", { day: "numeric", month: "short" }) : "—";
export const shortTime = v => v ? new Date(String(v).includes("T") || String(v).includes("Z") ? v : String(v).replace(" ", "T") + "Z").toLocaleString("ar-EG-u-nu-latn", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";
export const TONE = { new: "gold", assigned: "blue", opened: "blue", in_progress: "blue", pending_followup: "violet", completed: "green", not_completed: "red", cancelled: "gray", needs_parts: "violet", postponed: "teal", reopened: "gold", parts_available: "teal" };
export const statusPill = (s, label) => pill(label, TONE[s] || "gray");
export const avatarMini = (a, cls = "gk-av") => a?.avatar_path || a?.avatarPath || a?.hasAvatar ? h("img", { class: cls, src: `/api/accounts/${a.id}/avatar`, alt: "" }) : h("span", { class: cls }, String(a?.name || a?.displayName || "؟").slice(0, 1));
export const techs = async () => (await api("GET", "/api/accounts")).filter(a => a.role === "technician" && !a.disabled);

/* نموذج بورقة سفلية: يغلق ويعيد التحميل عند النجاح */
export function formSheet({ title, subtitle, fields, okText = "حفظ", danger = false, submit, done }) {
  const err = errBox();
  const go = btn(okText, danger ? "danger" : "gold", async () => { go.disabled = true; err.hidden = true; try { await submit(); s.close(); done?.(); } catch (e) { showErr(err, e.message); go.disabled = false; } }, "check");
  const s = openSheet({ title, subtitle, body: h("div", { class: "gk-form" }, err, fields), footer: go });
  return s;
}
export const numIn = (v = "", extra = {}) => h("input", { type: "number", min: 0, step: "any", inputmode: "decimal", value: v, ...extra });
export const mfmt = n => Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });

/* تنزيل/عرض عبر ui.js (Blob + مشاركة أندرويد) — لا روابط خارجية ولا download attr */
import { downloadApi as _dl, saveBlob, openViewer, hasPerm as _hp, fmtDate as _fd } from "./ui.js";
export { saveBlob, openViewer };
export async function downloadApi(path, name, opts) { try { return await _dl(path, name, opts); } catch (e) { toast(e.message, "err"); return false; } }
/* شبكة مرفقات: تفتح في العارض الداخلي */
export const gkFiles = (files, big = false) => h("div", { class: `gk-files ${big ? "big" : ""}` }, files.map((f, i) => h("button", { type: "button", class: "gk-thumb", "aria-label": f.name || "مرفق", onClick: () => openViewer(files, i) }, /^image\//.test(f.mime) ? h("img", { src: f.url, alt: f.name || "مرفق", loading: "lazy" }) : h("span", null, gi("visits", 24), h("small", null, "فيديو")))));
/* تواريخ الجهاز (تركيب/شراء) + تعديل لمن يملك device_dates */
export function editDeviceDates(serial, cur = {}, done = () => {}) {
  const inst = h("input", { type: "date", value: cur.installDate || "" }), buy = h("input", { type: "date", value: cur.purchaseDate || "" });
  formSheet({ title: "تواريخ الجهاز", subtitle: `السيريال: ${serial}`, fields: [field("تاريخ التركيب", inst), field("تاريخ الشراء", buy)], submit: () => api("PUT", "/api/devices/dates", { serialNumber: serial, installDate: inst.value || null, purchaseDate: buy.value || null }), done: () => { toast("تم حفظ التواريخ لهذا الجهاز"); done(); } });
}
export function deviceDates(v, user, onChange) {
  if (!v.serialNumber && !v.installDate && !v.purchaseDate) return null;
  const can = _hp(user, "device_dates") && v.serialNumber;
  return h("div", { class: "gk-dev" }, h("span", null, "التركيب: ", h("b", null, v.installDate ? _fd(v.installDate) : "—")), h("span", null, "الشراء: ", h("b", null, v.purchaseDate ? _fd(v.purchaseDate) : "—")), (v.installDate || v.purchaseDate) && h("span", { class: "gk-lock" }, gi("lock", 13), "مقفول للفني"), can && btn("تعديل التواريخ", "sm", () => editDeviceDates(v.serialNumber, v, onChange), "edit"));
}

/* مبدّل المظهر: داكن / فاتح / تلقائي */
export function themeSwitch() {
  const T = window.ggTheme; if (!T) return null;
  const box = h("div", { class: "gk-theme", role: "radiogroup", "aria-label": "المظهر" });
  const paint = () => box.replaceChildren(...[["dark", "داكن", "moon"], ["light", "فاتح", "sun"], ["auto", "تلقائي", "contrast"]].map(([v, l, i]) => h("button", { type: "button", role: "radio", "aria-checked": String(T.get() === v), class: T.get() === v ? "on" : "", onClick: () => { T.set(v); buzz(8); paint(); } }, gi(i, 18), l)));
  paint(); return box;
}
