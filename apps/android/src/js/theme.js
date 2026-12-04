/* المظهر: داكن / فاتح / تلقائي (حسب النظام) — يُحمَّل متزامنًا قبل الرسم لتفادي الوميض */
(function () {
  var KEY = "gg_theme", root = document.documentElement, mq = window.matchMedia ? matchMedia("(prefers-color-scheme: light)") : null;
  function get() { try { var v = localStorage.getItem(KEY); return v === "light" || v === "dark" ? v : "auto"; } catch (e) { return "auto"; } }
  function apply() {
    var m = get(), light = m === "light" || (m === "auto" && mq && mq.matches);
    root.classList.toggle("light", light); root.dataset.theme = light ? "light" : "dark";
    var t = document.querySelector('meta[name="theme-color"]'); if (t) t.setAttribute("content", light ? "#f5f2ea" : "#07090f");
    var c = document.querySelector('meta[name="color-scheme"]'); if (c) c.setAttribute("content", light ? "light" : "dark");
    try { var SB = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.StatusBar; if (SB && SB.setStyle) SB.setStyle({ style: light ? "LIGHT" : "DARK" }); } catch (e) {}
    window.dispatchEvent(new Event("gg:theme"));
  }
  function set(m) { try { localStorage.setItem(KEY, m); } catch (e) {} apply(); }
  window.ggTheme = { get: get, set: set, cycle: function () { var o = ["auto", "light", "dark"], n = o[(o.indexOf(get()) + 1) % 3]; set(n); return n; } };
  if (mq) (mq.addEventListener ? mq.addEventListener("change", apply) : mq.addListener(apply));
  apply();
})();
