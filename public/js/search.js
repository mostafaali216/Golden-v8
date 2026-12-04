import { h, api, icon, modal } from "./ui.js";

/** بحث شامل: عميل / هاتف / سيريال / رقم بلاغ / رقم الشركة الأم / عنوان */
export function openGlobalSearch(user) {
  if (document.querySelector(".gs-box")) return;
  const input = h("input", { class: "gs-input", placeholder: "ابحث: اسم عميل، هاتف، سيريال، رقم بلاغ…", autocomplete: "off", enterkeyhint: "search" }), list = h("div", { class: "gs-list" }, h("p", { class: "muted gs-hint" }, "اكتب حرفين على الأقل"));
  let seq = 0, timer = 0, m;
  const open = async o => { m.close(); try { const { openOrder } = await import("./pages/orders.js"); await openOrder(o.id, user, () => window.dispatchEvent(new Event("golden:refresh"))); } catch { location.hash = "#/orders"; } };
  input.addEventListener("input", () => {
    clearTimeout(timer); const q = input.value.trim(); if (q.length < 2) return list.replaceChildren(h("p", { class: "muted gs-hint" }, "اكتب حرفين على الأقل"));
    const my = ++seq;
    timer = setTimeout(async () => {
      try {
        const r = await api("GET", `/api/search?q=${encodeURIComponent(q)}`); if (my !== seq) return;
        const rows = r.orders.map(o => h("button", { class: "gs-row", type: "button", onClick: () => open(o) }, icon("orders", 18), h("div", null, h("b", null, `#${o.order_number ?? o.id} · ${o.customer_name}`), h("small", null, [o.phone1, o.brand, o.product_type, o.serial_number].filter(Boolean).join(" · "))), h("span", { class: `pill ${o.status}` }, o.status)));
        list.replaceChildren(...(rows.length ? rows : [h("p", { class: "muted gs-hint" }, "لا نتائج مطابقة")]));
      } catch (e) { list.replaceChildren(h("p", { class: "muted gs-hint" }, e.message)); }
    }, 220);
  });
  m = modal({ title: "بحث شامل", body: h("div", { class: "gs-box" }, input, list) }); setTimeout(() => input.focus(), 60);
}
export function bindSearchShortcut(user) {
  if (window.__gsBound) return; window.__gsBound = true;
  window.addEventListener("keydown", e => { const t = e.target?.tagName; if ((e.ctrlKey && e.code === "KeyK") || (e.code === "Slash" && !["INPUT", "TEXTAREA", "SELECT"].includes(t) && !e.target?.isContentEditable)) { e.preventDefault(); openGlobalSearch(user); } });
}
