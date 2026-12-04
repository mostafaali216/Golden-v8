/* لوحة توقيع كبيرة بملء الشاشة + مربع توقيع بعلامة + */
import { h, icon } from "./ui.js";

/** تفتح شاشة توقيع كبيرة. تُرجع PNG شفاف أو null عند الإلغاء. */
/** يطبّق لون الماركة على عنصر: --ac (الأساسي) و--ac-ink (لون النص فوقه) و--ac-dark */
export function applyAccent(el, hex) {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex || "")) { el.classList.remove("has-ac"); ["--ac", "--ac-ink", "--ac-dark"].forEach(k => el.style.removeProperty(k)); return; }
  const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255, lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const dk = v => Math.round(v * 0.55);
  el.style.setProperty("--ac", hex); el.style.setProperty("--ac-ink", lum > 0.62 ? "#111827" : "#ffffff"); el.style.setProperty("--ac-dark", `rgb(${dk(r)},${dk(g)},${dk(b)})`); el.classList.add("has-ac");
}

export function openSignaturePad({ title = "توقيع العميل", hint = "وقّع بإصبعك داخل المربع", accent = null } = {}) {
  return new Promise(resolve => {
    const canvas = h("canvas", { class: "sig-canvas", "aria-label": "مساحة التوقيع" }), ctx = canvas.getContext("2d");
    const confirmBtn = h("button", { class: "sig-btn ok", type: "button", disabled: true, onClick: () => done(crop()) }, icon("check", 20), "تأكيد");
    const cancelBtn = h("button", { class: "sig-btn", type: "button", onClick: () => done(null) }, "إلغاء");
    const eraser = h("button", { class: "sig-eraser", type: "button", "aria-label": "مسح التوقيع كله", onClick: clear }, icon("eraser", 20), "مسح");
    const placeholder = h("div", { class: "sig-hint" }, icon("edit", 22), hint);
    const wrap = h("div", { class: "sig-surface" }, placeholder, canvas);
    const box = h("div", { class: "sig-overlay", role: "dialog", "aria-modal": "true", "aria-label": title },
      h("header", { class: "sig-top" }, h("b", null, title), h("span", { class: "grow" }), eraser),
      wrap, h("footer", { class: "sig-bottom" }, cancelBtn, confirmBtn));
    applyAccent(box, accent);
    let drawing = false, dirty = false, last = null, minX = 1e9, minY = 1e9, maxX = -1, maxY = -1, dpr = 1;
    function fit() {
      const r = wrap.getBoundingClientRect(); dpr = Math.min(2, window.devicePixelRatio || 1);
      const keep = dirty ? ctx.getImageData(0, 0, canvas.width, canvas.height) : null;
      canvas.width = Math.max(300, Math.round(r.width * dpr)); canvas.height = Math.max(200, Math.round(r.height * dpr));
      ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#0b1b3a"; ctx.lineWidth = 3.2 * dpr;
      if (keep) ctx.putImageData(keep, 0, 0);
    }
    const pos = e => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) * canvas.width / r.width, y: (e.clientY - r.top) * canvas.height / r.height }; };
    canvas.addEventListener("pointerdown", e => { e.preventDefault(); canvas.setPointerCapture(e.pointerId); drawing = true; last = pos(e); ctx.beginPath(); ctx.arc(last.x, last.y, ctx.lineWidth / 2, 0, 7); ctx.fillStyle = "#0b1b3a"; ctx.fill(); mark(last); touch(); });
    canvas.addEventListener("pointermove", e => { if (!drawing) return; e.preventDefault(); for (const ev of (e.getCoalescedEvents?.() || [e])) { const p = pos(ev), mid = { x: (last.x + p.x) / 2, y: (last.y + p.y) / 2 }; ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.quadraticCurveTo(last.x, last.y, mid.x, mid.y); ctx.lineTo(p.x, p.y); ctx.stroke(); mark(p); last = p; } });
    const up = () => { drawing = false; }; canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
    function mark(p) { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); }
    function touch() { if (!dirty) { dirty = true; placeholder.hidden = true; confirmBtn.disabled = false; } }
    function clear() { ctx.clearRect(0, 0, canvas.width, canvas.height); dirty = false; minX = minY = 1e9; maxX = maxY = -1; placeholder.hidden = false; confirmBtn.disabled = true; navigator.vibrate?.(15); }
    function crop() {
      const pad = 14 * dpr, x = Math.max(0, minX - pad), y = Math.max(0, minY - pad), w = Math.min(canvas.width - x, maxX - minX + pad * 2), hh = Math.min(canvas.height - y, maxY - minY + pad * 2);
      const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(hh)); c.getContext("2d").drawImage(canvas, x, y, w, hh, 0, 0, c.width, c.height); return c.toDataURL("image/png");
    }
    const key = e => { if (e.key === "Escape") done(null); };
    function done(v) { document.removeEventListener("keydown", key); window.removeEventListener("resize", fit); box.remove(); resolve(v); }
    document.addEventListener("keydown", key); window.addEventListener("resize", fit);
    document.body.append(box); fit();
  });
}

/** مربع صغير بعلامة + يفتح شاشة التوقيع. يحمل حالة التوقيع ويعرض معاينته. */
export function signatureField({ label = "توقيع العميل" } = {}) {
  let data = null, accent = null;
  const slot = h("button", { class: "sig-box", type: "button", "aria-label": `${label} — اضغط للتوقيع` });
  async function open() { const v = await openSignaturePad({ title: label, accent }); if (v) { data = v; paint(); } }
  function paint() {
    slot.replaceChildren(...(data ? [h("img", { class: "sig-preview", src: data, alt: label }), h("span", { class: "sig-redo" }, icon("edit", 14), "إعادة التوقيع")] : [h("span", { class: "sig-plus" }, icon("plus", 34)), h("span", null, "اضغط هنا للتوقيع")]));
    slot.classList.toggle("signed", !!data);
  }
  slot.addEventListener("click", open); paint();
  return { el: slot, get data() { return data; }, clear() { data = null; paint(); }, setAccent(hex) { accent = hex || null; applyAccent(slot, accent); } };
}
