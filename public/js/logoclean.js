/** إزالة خلفية اللوجو (لون الحواف) وقص الهوامش الفارغة — يعمل داخل المتصفح بلا خدمات خارجية */
export function cleanLogo(src) {
  const w = src.width, h = src.height, cv = document.createElement("canvas"); cv.width = w; cv.height = h;
  const c = cv.getContext("2d", { willReadFrequently: true }); c.drawImage(src, 0, 0);
  const img = c.getImageData(0, 0, w, h), d = img.data, at = (x, y) => (y * w + x) * 4;
  // هل الحواف شفافة أصلًا؟ إذن لا حاجة للمعالجة
  let clear = 0, total = 0; for (let x = 0; x < w; x += 4) for (const y of [0, h - 1]) { total++; if (d[at(x, y) + 3] < 20) clear++; }
  if (clear / total < 0.8) {
    // لون الخلفية = الوسيط لعينات الحواف
    const rs = [], gs = [], bs = []; const take = (x, y) => { const i = at(x, y); rs.push(d[i]); gs.push(d[i + 1]); bs.push(d[i + 2]); };
    for (let x = 0; x < w; x += 3) { take(x, 0); take(x, h - 1); } for (let y = 0; y < h; y += 3) { take(0, y); take(w - 1, y); }
    const med = a => a.sort((p, q) => p - q)[a.length >> 1], br = med(rs), bg = med(gs), bb = med(bs), T = 46, F = 90;
    const dist = i => Math.hypot(d[i] - br, d[i + 1] - bg, d[i + 2] - bb);
    // تعبئة فيضية من الحواف فقط (حتى لا نمسح ألوانًا داخل الشعار تشبه الخلفية)
    const seen = new Uint8Array(w * h), st = []; const push = (x, y) => { const k = y * w + x; if (!seen[k] && dist(k * 4) < T) { seen[k] = 1; st.push(k); } };
    for (let x = 0; x < w; x++) { push(x, 0); push(x, h - 1); } for (let y = 0; y < h; y++) { push(0, y); push(w - 1, y); }
    while (st.length) { const k = st.pop(), x = k % w, y = (k / w) | 0; if (x > 0) push(x - 1, y); if (x < w - 1) push(x + 1, y); if (y > 0) push(x, y - 1); if (y < h - 1) push(x, y + 1); }
    for (let k = 0; k < w * h; k++) { const i = k * 4; if (seen[k]) d[i + 3] = 0; else { // حافة ناعمة بجوار الخلفية
      const x = k % w, y = (k / w) | 0; let near = false; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx >= 0 && ny >= 0 && nx < w && ny < h && seen[ny * w + nx]) { near = true; break; } }
      if (near) { const dd = dist(i); if (dd < F) d[i + 3] = Math.round(255 * (dd - T) / (F - T)); } } }
    c.putImageData(img, 0, 0);
  }
  // قص الشفاف
  let x0 = w, y0 = h, x1 = -1, y1 = -1; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[at(x, y) + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return src;
  const out = document.createElement("canvas"); out.width = x1 - x0 + 1; out.height = y1 - y0 + 1; out.getContext("2d").drawImage(cv, x0, y0, out.width, out.height, 0, 0, out.width, out.height); return out;
}
