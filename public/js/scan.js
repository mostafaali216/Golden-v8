import { h, toast } from "./ui.js";

export const scanSupported = () => "BarcodeDetector" in window && !!navigator.mediaDevices?.getUserMedia;

/** مسح باركود/QR بالكاميرا. يرجع النص أو null */
export function scanCode() {
  return new Promise(async res => {
    if (!scanSupported()) { toast("مسح الباركود غير مدعوم على هذا الجهاز — استخدم تصوير الملصق", "err"); return res(null); }
    let stream, stop = false;
    const video = h("video", { class: "scan-video", playsinline: true, muted: true, autoplay: true });
    const done = v => { stop = true; stream?.getTracks().forEach(t => t.stop()); ov.remove(); res(v); };
    const ov = h("div", { class: "scan-overlay" }, video, h("div", { class: "scan-frame" }), h("p", { class: "scan-hint" }, "وجّه الكاميرا نحو الباركود"), h("button", { class: "btn gold scan-x", type: "button", onClick: () => done(null) }, "إغلاق"));
    document.body.append(ov);
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false }); video.srcObject = stream; await video.play(); } catch { toast("تعذر فتح الكاميرا — تأكد من الصلاحية", "err"); return done(null); }
    const det = new window.BarcodeDetector();
    const tick = async () => { if (stop) return; try { const r = await det.detect(video); if (r[0]?.rawValue) { navigator.vibrate?.(60); return done(r[0].rawValue.trim()); } } catch {} setTimeout(tick, 180); };
    tick();
  });
}
