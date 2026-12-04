import { h, modal, toast, field } from "./ui.js";

let qrLoading;
function loadQr() {
  if (window.qrcode) return Promise.resolve();
  return qrLoading ||= new Promise((ok, no) => { const s = document.createElement("script"); s.src = "/vendor/qrcode.js"; s.onload = ok; s.onerror = () => no(new Error("تعذر تحميل مولّد QR")); document.head.append(s); });
}
async function qrNode(text) {
  try { await loadQr(); const qr = window.qrcode(0, "M"); qr.addData(text); qr.make(); const svg = new DOMParser().parseFromString(qr.createSvgTag({ cellSize: 5, margin: 2, scalable: true }), "image/svg+xml").documentElement; svg.setAttribute("class", "qr-svg"); return document.importNode(svg, true); }
  catch { return h("small", { class: "muted" }, "تعذر عرض QR — استخدم المفتاح اليدوي"); }
}

/** يطلب رمز التحقق بخطوتين أثناء الدخول */
export function askOtp() {
  return new Promise(res => {
    let done = false; const finish = v => { if (done) return; done = true; m.close(); res(v); };
    const code = h("input", { class: "otp-input", inputmode: "numeric", autocomplete: "one-time-code", maxlength: "12", placeholder: "000000", dir: "ltr" });
    const go = () => { const v = code.value.trim(); if (v) finish(v); };
    code.addEventListener("keydown", e => { if (e.key === "Enter") go(); });
    const m = modal({ title: "التحقق بخطوتين", subtitle: "حماية الحساب", onClose: () => finish(null), body: h("div", { class: "twofa-box" }, h("p", null, "افتح تطبيق المصادقة (Google Authenticator أو Microsoft Authenticator أو Authy أو Duo Mobile) واكتب الرمز المكوّن من 6 أرقام. أو اكتب أحد أكواد الاسترداد."), code), footer: [h("button", { class: "btn gold", onClick: go }, "تأكيد"), h("button", { class: "btn", onClick: () => finish(null) }, "إلغاء")] });
    setTimeout(() => code.focus(), 50);
  });
}

/** تسجيل دخول يدعم رمز التحقق بخطوتين */
export async function loginWithOtp(api, creds) {
  let r = await api("POST", "/api/auth/login", creds);
  while (r.needOtp) {
    const otp = await askOtp(); if (!otp) throw new Error("تم إلغاء الدخول");
    try { r = await api("POST", "/api/auth/login", { ...creds, otp }); } catch (e) { if (e.status === 401) { toast(e.message, "err"); continue; } throw e; }
  }
  return r.user;
}

/** قسم الأمان داخل "حسابي": تفعيل/تعطيل التحقق بخطوتين */
export function twoFactorSection(user, api) {
  const box = h("section", { class: "twofa-section" });
  const render = () => {
    box.replaceChildren(h("h3", null, "التحقق بخطوتين"),
      h("p", { class: "muted" }, user.twoFactor ? "مفعّل — يُطلب رمز من تطبيق المصادقة عند كل تسجيل دخول." : "أضف طبقة حماية: رمز متغيّر من Google Authenticator أو Microsoft Authenticator أو Authy أو Duo Mobile."),
      h("button", { class: `btn ${user.twoFactor ? "" : "gold"}`, onClick: user.twoFactor ? disable : enable }, user.twoFactor ? "تعطيل التحقق بخطوتين" : "تفعيل التحقق بخطوتين"));
  };
  async function enable() {
    let s; try { s = await api("POST", "/api/auth/2fa/setup"); } catch (e) { return toast(e.message, "err"); }
    const code = h("input", { inputmode: "numeric", maxlength: "9", placeholder: "000000", dir: "ltr", class: "otp-input" });
    const qr = h("div", { class: "qr-wrap" }); qrNode(s.uri).then(n => qr.replaceChildren(n));
    const m = modal({ title: "تفعيل التحقق بخطوتين", body: h("div", { class: "twofa-box" }, h("ol", null, h("li", null, "افتح تطبيق المصادقة واختر إضافة حساب، ثم امسح الرمز:"), h("li", null, "أو أدخل المفتاح يدويًا."), h("li", null, "اكتب الرمز الظاهر في التطبيق للتأكيد.")), qr, h("code", { class: "twofa-secret", dir: "ltr" }, s.secret.replace(/(.{4})/g, "$1 ").trim()), field("الرمز", code)), footer: [h("button", { class: "btn gold", onClick: async e => {
      e.currentTarget.disabled = true;
      try { const r = await api("POST", "/api/auth/2fa/enable", { code: code.value }); user.twoFactor = true; m.close(); showCodes(r.recoveryCodes); render(); } catch (er) { toast(er.message, "err"); e.currentTarget.disabled = false; }
    } }, "تفعيل")] });
  }
  function showCodes(codes) {
    const text = codes.join("\n");
    modal({ title: "أكواد الاسترداد", subtitle: "احفظها الآن", body: h("div", { class: "twofa-box" }, h("p", null, "كل كود يُستخدم مرة واحدة لو فقدت هاتفك. لن تظهر مرة أخرى."), h("pre", { class: "twofa-codes", dir: "ltr" }, text)), footer: [h("button", { class: "btn gold", onClick: async () => { try { await navigator.clipboard.writeText(text); toast("تم النسخ"); } catch { toast("انسخها يدويًا", "err"); } } }, "نسخ الأكواد")] });
  }
  function disable() {
    const pw = h("input", { type: "password", autocomplete: "current-password" }), code = h("input", { inputmode: "numeric", maxlength: "9", dir: "ltr", class: "otp-input" });
    const m = modal({ title: "تعطيل التحقق بخطوتين", body: h("div", { class: "twofa-box" }, field("كلمة المرور", pw), field("رمز التحقق الحالي", code)), footer: [h("button", { class: "btn danger", onClick: async e => {
      e.currentTarget.disabled = true;
      try { await api("POST", "/api/auth/2fa/disable", { password: pw.value, code: code.value }); user.twoFactor = false; m.close(); toast("تم تعطيل التحقق بخطوتين"); render(); } catch (er) { toast(er.message, "err"); e.currentTarget.disabled = false; }
    } }, "تعطيل")] });
  }
  render(); return box;
}
