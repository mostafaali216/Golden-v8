import { h, api, toast } from "./ui.js";

/** اللون الغالب في اللوجو (يتجاهل الأبيض والرمادي والشفاف) */
export function dominantColor(canvas) {
  try {
    const s = document.createElement("canvas"); s.width = s.height = 48; const c = s.getContext("2d", { willReadFrequently: true }); c.drawImage(canvas, 0, 0, 48, 48);
    const d = c.getImageData(0, 0, 48, 48).data, bins = new Map();
    for (let i = 0; i < d.length; i += 4) {
      const [r, g, b, a] = [d[i], d[i + 1], d[i + 2], d[i + 3]]; if (a < 200) continue;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx - mn < 40 || mx > 245 || mx < 25) continue;       // رمادي/أبيض/أسود
      const k = `${r >> 5},${g >> 5},${b >> 5}`, e = bins.get(k) || { n: 0, r: 0, g: 0, b: 0 }; e.n++; e.r += r; e.g += g; e.b += b; bins.set(k, e);
    }
    const best = [...bins.values()].sort((x, y) => y.n - x.n)[0]; if (!best) return null;
    return "#" + [best.r, best.g, best.b].map(v => Math.round(v / best.n).toString(16).padStart(2, "0")).join("");
  } catch { return null; }
}
export async function autoBrandColor(b, canvas) { const col = dominantColor(canvas); if (col) { await api("PUT", `/api/catalog/brands/${b.id}/color`, { color: col }); b.color = col; } return col; }

/** منتقي لون الماركة (يظهر بجوار اللوجو) */
export function brandColorPicker(b) {
  const inp = h("input", { type: "color", value: b.color || "#c9962a", class: "brand-color-input", "aria-label": `لون ${b.name}` });
  inp.addEventListener("change", async () => { try { await api("PUT", `/api/catalog/brands/${b.id}/color`, { color: inp.value }); b.color = inp.value; toast("تم حفظ لون الماركة"); } catch (e) { toast(e.message, "err"); } });
  const reset = h("button", { class: "btn sm ghost", type: "button", onClick: async () => { await api("PUT", `/api/catalog/brands/${b.id}/color`, { color: null }); b.color = null; inp.value = "#c9962a"; toast("رجع للون الافتراضي"); } }, "افتراضي");
  return h("div", { class: "brand-color-ctl" }, h("small", null, "لون الثيم"), inp, reset);
}
