import { h, api, toast, modal, field } from "../ui.js";
import { twoFactorSection } from "../twofa.js";
import { sessionsSection } from "./ops.js";
import { appLockSection } from "../applock.js";

export function avatar(user, className = "avatar") {
  return user?.avatarUrl
    ? h("img", { class: `${className} avatar-photo`, src: user.avatarUrl, alt: `صورة ${user.displayName || "المستخدم"}`, loading: "lazy" })
    : h("span", { class: className, "aria-label": user?.displayName || "المستخدم" }, String(user?.displayName || "م").trim().slice(0, 1));
}


/** قص الصورة الشخصية: اسحب لتحريك الصورة والشريط للتكبير، الناتج مربع 512px */
function makeCropper(img) {
  const S = 260, c = document.createElement("canvas"); c.width = c.height = S; c.className = "crop-canvas";
  const base = Math.max(S / img.width, S / img.height); let z = 1, ox = 0, oy = 0;
  const clamp = () => { const w = img.width * base * z, hh = img.height * base * z; ox = Math.min(0, Math.max(S - w, ox)); oy = Math.min(0, Math.max(S - hh, oy)); };
  const draw = (cv = c, k = 1) => { const g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(img, ox * k, oy * k, img.width * base * z * k, img.height * base * z * k); };
  const redraw = () => { clamp(); draw(); };
  ox = (S - img.width * base) / 2; oy = (S - img.height * base) / 2; redraw();
  let drag = null; c.addEventListener("pointerdown", e => { drag = { x: e.clientX, y: e.clientY, ox, oy }; c.setPointerCapture?.(e.pointerId); });
  c.addEventListener("pointermove", e => { if (!drag) return; const k = S / c.getBoundingClientRect().width; ox = drag.ox + (e.clientX - drag.x) * k; oy = drag.oy + (e.clientY - drag.y) * k; redraw(); });
  c.addEventListener("pointerup", () => { drag = null; }); c.addEventListener("pointercancel", () => { drag = null; });
  const zoom = h("input", { type: "range", min: 1, max: 4, step: 0.02, value: 1, "aria-label": "تكبير", onInput: () => { const cx = S / 2, ratio = Number(zoom.value) / z; ox = cx - (cx - ox) * ratio; oy = cx - (cx - oy) * ratio; z = Number(zoom.value); redraw(); } });
  return { el: h("div", { class: "crop-box" }, c, zoom, h("small", { class: "muted" }, "اسحب لتحريك الصورة · الشريط للتكبير")), export: () => { const o = document.createElement("canvas"); o.width = o.height = 512; draw(o, 512 / S); return o.toDataURL("image/jpeg", 0.9); } };
}

export function editProfilePhoto(user, onSaved = () => {}) {
  const picker = h("input", { type: "file", accept: "image/jpeg,image/png,image/webp", class: "avatar-picker" });
  const preview = h("div", { class: "avatar-preview" }, avatar(user, "avatar xl"));
  const err = h("div", { class: "form-error", hidden: true });
  let file = null, objectUrl = null, m, crop = null;
  picker.addEventListener("change", () => {
    err.hidden = true; file = picker.files?.[0] || null;
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 3 * 1024 * 1024) {
      file = null; picker.value = ""; err.textContent = "اختر صورة JPG أو PNG أو WebP حتى 3 ميجابايت"; err.hidden = false; return;
    }
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = URL.createObjectURL(file);
    const img = new Image(); img.onload = () => { crop = makeCropper(img); preview.replaceChildren(crop.el); }; img.onerror = () => { err.textContent = "تعذر فتح الصورة"; err.hidden = false; }; img.src = objectUrl;
  });
  const save = h("button", { class: "btn gold", onClick: async e => {
    if (!file) return toast("اختر الصورة أولًا", "err");
    e.currentTarget.disabled = true; err.hidden = true;
    try {
      const imageBase64 = crop.export();
      const result = await api("POST", "/api/me/avatar", { imageBase64 });
      const updated = { ...user, avatarUrl: result.avatarUrl };
      onSaved(updated); toast("تم تحديث صورتك الشخصية"); m.close();
    } catch (error) { err.textContent = error.message; err.hidden = false; e.currentTarget.disabled = false; }
  } }, "حفظ الصورة");
  m = modal({ title: "حسابي", subtitle: user.displayName, body: h("div", { class: "profile-editor" }, preview, err, field("اختر صورة (JPG أو PNG أو WebP، حتى 3 ميجابايت)", picker), h("small", { class: "muted" }, "ستظهر صورتك لزملائك في قائمة المحادثات والواجهة."), twoFactorSection(user, api), sessionsSection(), appLockSection()), footer: [h("button", { class: "btn ghost", onClick: () => m.close() }, "إلغاء"), save], onClose: () => { if (objectUrl) URL.revokeObjectURL(objectUrl); } });
}
