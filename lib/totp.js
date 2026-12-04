import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function newSecret() { const b = randomBytes(20); let bits = "", out = ""; for (const x of b) bits += x.toString(2).padStart(8, "0"); for (let i = 0; i + 5 <= bits.length; i += 5) out += A[parseInt(bits.slice(i, i + 5), 2)]; return out; }
function decode(s) { let bits = ""; for (const c of s.replace(/=+$/, "").toUpperCase()) { const i = A.indexOf(c); if (i < 0) return null; bits += i.toString(2).padStart(5, "0"); } const out = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(out); }
export function totpAt(secret, t = Date.now(), step = 30, digits = 6) {
  const key = decode(secret); if (!key) return null; const ctr = Buffer.alloc(8); ctr.writeBigUInt64BE(BigInt(Math.floor(t / 1000 / step)));
  const h = createHmac("sha1", key).update(ctr).digest(), o = h[h.length - 1] & 15;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 10 ** digits)).padStart(digits, "0");
}
export function verifyTotp(secret, code, window = 1) {
  const c = String(code || "").replace(/\s/g, ""); if (!/^\d{6}$/.test(c)) return false;
  for (let w = -window; w <= window; w++) { const e = totpAt(secret, Date.now() + w * 30000); if (e && timingSafeEqual(Buffer.from(e), Buffer.from(c))) return true; }
  return false;
}
export const otpauthUri = (secret, account, issuer = "Golden") => `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
