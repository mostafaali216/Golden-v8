/* جسر تطبيق أندرويد (Capacitor): حفظ التنزيلات، الصلاحيات، البصمة، الإشعارات المحلية. لا يستورد أي ملف آخر. */
const cap = () => window.Capacitor;
export const isNativeApp = () => !!cap()?.isNativePlatform?.();
let plugin = null;
export const GN = () => (isNativeApp() ? (plugin ||= cap().registerPlugin("GoldenNative")) : null);

const MIME = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", mp4: "video/mp4", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", csv: "text/csv", gz: "application/gzip", txt: "text/plain" };
export const mimeFor = (name, blobType) => (blobType && blobType !== "application/octet-stream" ? blobType : MIME[String(name).split(".").pop().toLowerCase()] || "application/octet-stream");

/** يحفظ في التنزيلات/Golden ويعيد {uri,path} أو null لو الجسر غير متاح */
export async function saveToDownloads(name, mime, b64) {
  const g = GN(); if (!g) return null;
  try { return await g.saveToDownloads({ name, mime, data: b64 }); } catch (e) { console.warn("saveToDownloads", e?.message || e); return null; }
}
export const openSaved = (uri, mime) => GN()?.openFile({ uri, mime }).catch(() => {});

export async function permissionState() { try { return await GN()?.permissionState(); } catch { return null; } }
export async function requestAllPermissions() { try { return await GN()?.requestAll(); } catch { return null; } }
export const openAppSettings = () => GN()?.openSettings().catch(() => {});
export async function systemNotify(title, body, id) { try { await GN()?.notify({ title, body, id }); return true; } catch { return false; } }

/** حالة البصمة: ok | none_enrolled | no_hardware | hw_unavailable | update_required | unsupported (الإضافة غير موجودة بالتطبيق) */
export async function biometricStatus() {
  const g = GN(); if (!g) return { status: "unsupported", ok: false };
  try { return await g.biometricStatus(); } catch { return { status: "unsupported", ok: false }; }
}
export async function biometricAuth(title, subtitle) {
  const g = GN(); if (!g) throw new Error("unsupported");
  return g.biometricAuth({ title, subtitle, cancel: "إلغاء" });
}
