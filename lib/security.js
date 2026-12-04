import { randomBytes, scryptSync, timingSafeEqual, createHash } from "node:crypto";

export function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  return `s1:${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
}
export function verifyPassword(password, stored) {
  const [v, salt, expected] = String(stored).split(":");
  if (v !== "s1" || !salt || !expected) return false;
  const actual = scryptSync(password, salt, 64);
  const exp = Buffer.from(expected, "hex");
  return actual.length === exp.length && timingSafeEqual(actual, exp);
}
export const DUMMY_HASH = hashPassword(randomBytes(8).toString("hex"));
export const newToken = () => randomBytes(32).toString("base64url");
export const sha256 = v => createHash("sha256").update(v).digest("hex");

/** كلمة مرور قوية: 12 حرفًا على الأقل مع حرف وأرقام */
export function passwordProblem(p) {
  if (typeof p !== "string" || p.length < 12) return "كلمة المرور 12 حرفًا على الأقل";
  if (p.length > 120) return "كلمة المرور طويلة جدًا";
  if (!/[A-Za-z؀-ۿ]/.test(p) || !/\d/.test(p)) return "استخدم حروفًا وأرقامًا في كلمة المرور";
  return null;
}

export function securityHeaders(res, { secure }) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("Permissions-Policy", "camera=(self), microphone=(self), geolocation=(self)");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self' data:; img-src 'self' data: blob:; media-src 'self' blob: data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self' https://*.manus.computer https://manus.im https://*.manus.im");
  if (secure) res.setHeader("Strict-Transport-Security", "max-age=15552000; includeSubDomains");
}

export function makeRateLimiter({ windowMs, max }) {
  const hits = new Map();
  setInterval(() => { const n = Date.now(); for (const [k, v] of hits) if (v.reset < n) hits.delete(k); }, 60_000).unref();
  return key => {
    const n = Date.now(); let h = hits.get(key);
    if (!h || h.reset < n) { h = { count: 0, reset: n + windowMs }; hits.set(key, h); }
    h.count++;
    return h.count <= max ? 0 : Math.ceil((h.reset - n) / 1000);
  };
}

/** قفل تسجيل الدخول بعد محاولات فاشلة (لكل مستخدم ولكل IP) */
export function makeLoginGuard({ maxUser = 5, maxIp = 25, lockMs = 15 * 60_000 } = {}) {
  const m = new Map();
  setInterval(() => { const n = Date.now(); for (const [k, v] of m) if (v.until < n && n - v.first > lockMs) m.delete(k); }, 60_000).unref();
  const keys = (ip, user) => [[`ip:${ip}`, maxIp], [`u:${String(user).toLowerCase().slice(0, 80)}`, maxUser]];
  return {
    wait(ip, user) { const n = Date.now(); let w = 0; for (const [k] of keys(ip, user)) { const v = m.get(k); if (v && v.until > n) w = Math.max(w, Math.ceil((v.until - n) / 1000)); } return w; },
    fail(ip, user) { const n = Date.now(); for (const [k, lim] of keys(ip, user)) { let v = m.get(k); if (!v || n - v.first > lockMs) v = { count: 0, first: n, until: 0 }; v.count++; if (v.count >= lim) v.until = n + lockMs; m.set(k, v); } },
    ok(user) { m.delete(`u:${String(user).toLowerCase().slice(0, 80)}`); },
  };
}
