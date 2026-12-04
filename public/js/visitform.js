/* يرسم نموذج الزيارة (صورة PNG) بتصميم رسمي: لوجو الماركة أو لوجو المركز، بيانات منظمة، توقيع العميل */
import { cleanLogo } from "./logoclean.js";
import { mediaBlobUrl } from "./ui.js";

const FONT = "'IBM Plex Sans Arabic','Cairo','Tahoma',sans-serif";
const C0 = { navy: "#0b1b3a", navy2: "#16315f", gold: "#c9962a", goldSoft: "#fbf3df", bg: "#f2f5fa", card: "#ffffff", line: "#dfe6f0", text: "#18283b", muted: "#6b7a90", green: "#15803d" };
const loadImg = src => new Promise(ok => { if (!src) return ok(null); const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
const rr = (c, x, y, w, h, r) => { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); };
function wrap(c, text, maxW) {
  const out = []; for (const para of String(text ?? "").split(/\r?\n/)) {
    let line = ""; for (const w of para.split(/\s+/).filter(Boolean)) { const n = line ? `${line} ${w}` : w; if (c.measureText(n).width > maxW && line) { out.push(line); line = w; } else line = n; }
    out.push(line);
  } return out.length ? out : [""];
}

/**
 * @param {object} o { title, number, dateText, brandName, logoPath (مسار /api/brands/ID/logo أو null), sections:[{title, rows:[[label,value]]}], parts:[{name,qty}], report, charge, signatureData, absentReason }
 * @returns {Promise<string>} data URL (PNG)
 */
function theme(hex) {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex || "")) return C0;
  const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255, mix = (k, w) => `rgb(${Math.round(r * k + 255 * (1 - k) * w)},${Math.round(g * k + 255 * (1 - k) * w)},${Math.round(b * k + 255 * (1 - k) * w)})`;
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255, dark = k => `rgb(${Math.round(r * k)},${Math.round(g * k)},${Math.round(b * k)})`;
  // لو اللون فاتح جدًا نغمّقه للعناوين حتى تبقى القراءة آمنة
  const base = lum > 0.7 ? dark(0.6) : hex;
  return { ...C0, navy: dark(lum > 0.7 ? 0.3 : 0.42), navy2: dark(lum > 0.7 ? 0.45 : 0.62), gold: base, goldSoft: mix(0.12, 1), bg: mix(0.07, 1), line: mix(0.22, 1) };
}
export async function renderVisitForm(o) {
  const C = theme(o.accent);
  try { await Promise.all([document.fonts.load(`700 26px ${FONT}`), document.fonts.load(`400 24px ${FONT}`)]); } catch { /* الخط الاحتياطي */ }
  const logoSrc = o.logoPath ? await mediaBlobUrl(o.logoPath).catch(() => null) : null;
  const [brandLogo, centerLogo, sig] = await Promise.all([loadImg(logoSrc), loadImg("/logo.webp"), loadImg(o.signatureData)]);
  const rawLogo = brandLogo || centerLogo, logo = rawLogo ? (() => { try { return cleanLogo(rawLogo); } catch { return rawLogo; } })() : null, W = 1200, M = 48, cv = document.createElement("canvas"); cv.width = W; cv.height = 7000; const c = cv.getContext("2d");
  c.direction = "rtl"; c.textAlign = "right"; c.fillStyle = C.bg; c.fillRect(0, 0, W, 7000);
  // رأس الصفحة
  const g = c.createLinearGradient(0, 0, W, 230); g.addColorStop(0, C.navy); g.addColorStop(1, C.navy2); c.fillStyle = g; c.fillRect(0, 0, W, 230);
  c.fillStyle = C.gold; c.fillRect(0, 226, W, 6);
  if (logo) { const k = Math.min(300 / logo.width, 170 / logo.height); c.drawImage(logo, W - M - logo.width * k, 115 - logo.height * k / 2, logo.width * k, logo.height * k); }
  const tx = W - M - (logo ? Math.min(300, logo.width * Math.min(300 / logo.width, 170 / logo.height)) : 0) - 40; c.fillStyle = "#fff"; c.font = `800 46px ${FONT}`; c.fillText(o.title || "تقرير زيارة صيانة", tx, 105);
  c.font = `500 24px ${FONT}`; c.fillStyle = "#cdd7ea"; c.fillText(o.brandName ? `${o.brandName} · مركز Golden للصيانة` : "Golden Maintenance Center", tx, 148);
  c.fillText([o.number, o.dateText].filter(Boolean).join("   ·   "), tx, 186);
  let y = 270;
  const colW = (W - M * 2 - 24) / 2;
  const heading = t => { c.fillStyle = C.gold; rr(c, W - M - 8, y - 26, 8, 34, 4); c.fill(); c.fillStyle = C.navy; c.font = `800 28px ${FONT}`; c.fillText(t, W - M - 24, y); y += 30; };
  const cell = (x, yy, w, label, value) => {
    c.font = `500 25px ${FONT}`; const lines = wrap(c, value || "—", w - 36), h = 58 + lines.length * 36;
    return { h, draw() { rr(c, x, yy, w, h, 16); c.fillStyle = C.card; c.fill(); c.strokeStyle = C.line; c.lineWidth = 1.5; c.stroke(); c.fillStyle = C.gold; c.font = `700 21px ${FONT}`; c.fillText(label, x + w - 18, yy + 34); c.fillStyle = C.text; c.font = `500 25px ${FONT}`; lines.forEach((l, i) => c.fillText(l, x + w - 18, yy + 70 + i * 36)); } };
  };
  for (const sec of o.sections || []) {
    heading(sec.title); const rows = sec.rows.filter(r => r[1] !== undefined);
    for (let i = 0; i < rows.length; i += 2) {
      const a = cell(W - M - colW, y, colW, ...rows[i]), b = rows[i + 1] ? cell(M, y, colW, ...rows[i + 1]) : null, hh = Math.max(a.h, b?.h || 0);
      // نفس الارتفاع للخليتين
      for (const [cl, x, r] of [[a, W - M - colW, rows[i]], [b, M, rows[i + 1]]]) if (cl) { const n = cell(x, y, colW, ...r); n.h = hh; rr(c, x, y, colW, hh, 16); c.fillStyle = C.card; c.fill(); c.strokeStyle = C.line; c.lineWidth = 1.5; c.stroke(); c.fillStyle = C.gold; c.font = `700 21px ${FONT}`; c.fillText(r[0], x + colW - 18, y + 34); c.fillStyle = C.text; c.font = `500 25px ${FONT}`; wrap(c, r[1] || "—", colW - 36).forEach((l, k) => c.fillText(l, x + colW - 18, y + 70 + k * 36)); }
      y += hh + 16;
    }
    y += 14;
  }
  // التقرير
  heading("تقرير الفني"); c.font = `500 25px ${FONT}`; const rl = wrap(c, o.report || "—", W - M * 2 - 40), rh = 40 + rl.length * 38;
  rr(c, M, y, W - M * 2, rh, 16); c.fillStyle = C.card; c.fill(); c.strokeStyle = C.line; c.stroke(); c.fillStyle = C.text; rl.forEach((l, i) => c.fillText(l, W - M - 20, y + 48 + i * 38)); y += rh + 30;
  // القطع والمبلغ
  heading(o.partsTitle || "القطع والمبلغ"); const parts = o.parts || [], ph = 24 + Math.max(1, parts.length) * 44 + 70;
  rr(c, M, y, W - M * 2, ph, 16); c.fillStyle = C.card; c.fill(); c.strokeStyle = C.line; c.stroke();
  c.fillStyle = C.text; c.font = `500 25px ${FONT}`; if (!parts.length) c.fillText("لا توجد قطع مستبدلة", W - M - 20, y + 50); parts.forEach((p, i) => { c.textAlign = "right"; c.fillText(p.name, W - M - 20, y + 50 + i * 44); c.textAlign = "left"; c.fillStyle = C.muted; c.fillText(p.right ?? `× ${p.qty}`, M + 24, y + 50 + i * 44); c.fillStyle = C.text; c.textAlign = "right"; });
  const ty = y + ph - 50; c.strokeStyle = C.line; c.beginPath(); c.moveTo(M + 16, ty - 26); c.lineTo(W - M - 16, ty - 26); c.stroke(); c.font = `800 27px ${FONT}`; c.fillStyle = C.navy; c.fillText(o.totalLabel || "المبلغ المحصل", W - M - 20, ty + 12); c.textAlign = "left"; c.fillStyle = C.green; c.fillText(`${Number(o.charge) || 0} جنيه`, M + 24, ty + 12); c.textAlign = "right"; y += ph + 34;
  // التوقيع
  heading(o.absentReason ? "تعذر الحصول على توقيع العميل" : "توقيع العميل"); const sh = o.absentReason ? 170 : 290;
  rr(c, M, y, W - M * 2, sh, 18); c.fillStyle = C.card; c.fill(); c.strokeStyle = C.gold; c.lineWidth = 2; c.setLineDash([10, 8]); c.stroke(); c.setLineDash([]);
  if (o.absentReason) { c.fillStyle = C.text; c.font = `500 25px ${FONT}`; wrap(c, o.absentReason, W - M * 2 - 40).slice(0, 3).forEach((l, i) => c.fillText(l, W - M - 22, y + 56 + i * 38)); }
  else if (sig) { const k = Math.min((W - M * 2 - 120) / sig.width, 220 / sig.height, 1.4); c.drawImage(sig, W / 2 - sig.width * k / 2, y + 30 + (230 - sig.height * k) / 2, sig.width * k, sig.height * k); c.strokeStyle = C.line; c.lineWidth = 1.5; c.beginPath(); c.moveTo(M + 80, y + sh - 34); c.lineTo(W - M - 80, y + sh - 34); c.stroke(); }
  y += sh + 36;
  // تذييل
  c.fillStyle = C.navy; c.fillRect(0, y, W, 96); c.fillStyle = C.gold; c.fillRect(0, y, W, 4); c.textAlign = "center"; c.fillStyle = "#fff"; c.font = `700 24px ${FONT}`; c.fillText("شكرًا لثقتكم — Golden Maintenance Center", W / 2, y + 44); c.font = `400 19px ${FONT}`; c.fillStyle = "#b9c6de"; c.fillText(`تم إنشاء هذا النموذج تلقائيًا من تطبيق Golden · ${o.dateText || ""}`, W / 2, y + 76);
  const out = document.createElement("canvas"); out.width = W; out.height = y + 96; out.getContext("2d").drawImage(cv, 0, 0);
  return out.toDataURL("image/png");
}
