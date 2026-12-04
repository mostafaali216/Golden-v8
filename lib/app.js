import { existsSync, createReadStream, statSync } from "node:fs";
import { join, extname, normalize, resolve, sep } from "node:path";
import { randomBytes } from "node:crypto";
import { tx } from "./db.js";
import { putObject, getObject } from "./storage.js";
import { sendBytes } from "./http.js";
import { createHub } from "./hub.js";
import { hashPassword, verifyPassword, DUMMY_HASH, newToken, sha256, passwordProblem, securityHeaders, makeRateLimiter, makeLoginGuard } from "./security.js";

import { registerWarehouse } from "./routes_warehouse.js";
import { registerFinance } from "./routes_finance.js";
import { registerMisc } from "./routes_misc.js";
import { registerChat } from "./routes_chat.js";
import { registerPlus } from "./routes_plus.js";
import { registerBatch1 } from "./routes_batch1.js";
import { registerBatch2 } from "./routes_batch2.js";
import { registerBatch3 } from "./routes_batch3.js";
import { registerBatch4, dayStr } from "./routes_batch4.js";
import { registerBatch5 } from "./routes_batch5.js";
import { newSecret, verifyTotp, otpauthUri, totpAt } from "./totp.js";
import { ROLES, ROLE_LABELS, STATUS_LABELS, CAPS, PERMS, ROLE_PERMS, PERM_KEYS, effectivePerms, diffPerms, can, HttpError, bad, forbidden, notFound, normalizeSerial, str, need, intId, dateOnly, num, money, monthRange, rateFor } from "./util.js";
export { ROLES, ROLE_LABELS, STATUS_LABELS, can, HttpError, normalizeSerial };
const PRODUCT_TYPES = ["تكييف", "أجهزة منزلية"];

const MIME_OK = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "video/mp4": ".mp4", "video/webm": ".webm", "video/quicktime": ".mov" };
const STATIC_TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".png": "image/png", ".webp": "image/webp", ".ico": "image/x-icon", ".json": "application/json", ".webmanifest": "application/manifest+json" };

export function createApp(db, { dataDir, publicDir, secureCookies = false, trustProxy = true } = {}) {
  const loginGuard = makeLoginGuard();
  const apiLimiter = makeRateLimiter({ windowMs: 60_000, max: 600 });
  const q = (sql, ...params) => db.all(sql, params);
  const one = (sql, ...params) => db.get(sql, params);
  const run = (sql, ...params) => db.run(sql, params);
  const loadPricing = async () => Object.fromEntries((await q("SELECT `key`,value FROM pricing")).map(r => [r.key, r.value]));
  const setting = async (k, d) => (await one("SELECT value FROM settings WHERE `key`=?", k))?.value ?? d;
  const event = (o) => run("INSERT INTO events (order_id,visit_id,actor_id,actor_role,type,from_status,to_status,details) VALUES (?,?,?,?,?,?,?,?)", o.orderId ?? null, o.visitId ?? null, o.user?.id ?? null, o.user?.role ?? null, o.type, o.from ?? null, o.to ?? null, o.details ?? null);
  const nextOrderNumber = async () => {
    const updated = await run("UPDATE settings SET value=value+1 WHERE `key`='order_number_seq'");
    if (!updated.changes) throw new Error("تعذر تخصيص رقم البلاغ التسلسلي");
    const row = await one("SELECT value FROM settings WHERE `key`='order_number_seq'");
    const number = Number(row?.value);
    if (!Number.isSafeInteger(number) || number < 1) throw new Error("رقم البلاغ التسلسلي غير صالح");
    return number;
  };

  const publicUser = a => ({ id: a.id, username: a.username, displayName: a.display_name, role: a.role, roleLabel: ROLE_LABELS[a.role], mustChangePassword: !!a.must_change_password, twoFactor: !!a.totp_enabled, phone: a.phone, avatarUrl: a.avatar_path ? `/api/accounts/${a.id}/avatar` : null, permissions: effectivePerms(a) });

  /* ───────── الجلسات ───────── */
  const secureFor = req => secureCookies || String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim().toLowerCase() === "https";
  const sessionCookie = req => secureFor(req) ? "__Host-golden" : "golden";
  function parseCookies(h) { const o = {}; for (const part of String(h || "").split(";")) { const i = part.indexOf("="); if (i > 0) { const v = part.slice(i + 1).trim(); try { o[part.slice(0, i).trim()] = decodeURIComponent(v); } catch { o[part.slice(0, i).trim()] = v; } } } return o; }
  const tokenFrom = req => { const m = String(req.headers.authorization || "").match(/^Bearer\s+([A-Za-z0-9_-]{20,100})$/); return m ? m[1] : parseCookies(req.headers.cookie)[sessionCookie(req)]; };
  const seenAt = new Map();
  async function sessionFrom(req) {
    const token = tokenFrom(req);
    if (!token) return null;
    const s = (await one("SELECT a.*, s.expires_at FROM sessions s JOIN accounts a ON a.id=s.account_id WHERE s.id=?", sha256(token)));
    if (!s || Number(s.expires_at) < Date.now() || s.disabled) return null;
    const now = Date.now();
    if (now - (seenAt.get(s.id) || 0) > 20_000) { seenAt.set(s.id, now); run("UPDATE accounts SET last_seen_at=CURRENT_TIMESTAMP WHERE id=?", s.id).catch(() => {}); }
    return s;
  }
  async function startSession(req, res, account, remember, ip) {
    const token = newToken(); const ttl = remember ? 30 * 864e5 : 12 * 36e5;
    const ua = String(req.headers?.["user-agent"] || "").slice(0, 190);
    try { const seen = await one("SELECT COUNT(*) n, SUM(CASE WHEN ip=? THEN 1 ELSE 0 END) same FROM sessions WHERE account_id=?", ip, account.id); if (Number(seen?.n) > 0 && !Number(seen?.same)) await run("INSERT INTO notifications (recipient_id,type,title,message) VALUES (?,?,?,?)", account.id, "security", "تسجيل دخول من جهاز جديد", `تم تسجيل الدخول إلى حسابك من عنوان جديد (${ip || "غير معروف"}). إن لم تكن أنت فغيّر كلمة المرور وأنهِ الجلسات من «حسابي».`); } catch {}
    (await run("INSERT INTO sessions (id, account_id, expires_at, ip, ua) VALUES (?,?,?,?,?)", sha256(token), account.id, Date.now() + ttl, ip, ua));
    (await run("UPDATE accounts SET last_seen_at=CURRENT_TIMESTAMP WHERE id=?", account.id));
    const secure = secureFor(req);
    res.setHeader("Set-Cookie", `${sessionCookie(req)}=${token}; Path=/; HttpOnly; SameSite=${secure ? "None" : "Lax"}${secure ? "; Secure" : ""}${remember ? `; Max-Age=${ttl / 1000}` : ""}`);
    return token;
  }
  const clearCookie = (req, res) => { const secure = secureFor(req); res.setHeader("Set-Cookie", `${sessionCookie(req)}=; Path=/; HttpOnly; SameSite=${secure ? "None" : "Lax"}; Max-Age=0${secure ? "; Secure" : ""}`); };

  /* ───────── المسارات ───────── */
  /* سجل تدقيق تلقائي لكل عملية كتابة ناجحة (بدون قيم حساسة) */
  const AUDIT_SKIP = /^\/api\/(auth|chat|public|push|me\/(location|notifications|push|presence|attendance))/, SENS = /pass|token|signature|base64|secret|otp|code|data|photo|receipt/i;
  const autoAudit = (method, path, params, body, s) => { try {
    if (AUDIT_SKIP.test(path)) return;
    const p = path.replace(/\/\d+/g, "/:id"), seg = path.split("/")[2] || "api", id = Number(Object.values(params).find(v => /^\d+$/.test(v))) || null;
    const det = body && typeof body === "object" ? Object.entries(body).filter(([k, v]) => !SENS.test(k) && ["string", "number", "boolean"].includes(typeof v) && String(v).length <= 60).slice(0, 8).map(([k, v]) => `${k}=${v}`).join("، ") : "";
    run("INSERT INTO audit (action,entity,entity_id,amount,details,actor_id) VALUES (?,?,?,?,?,?)", `${method} ${p}`.slice(0, 250), seg.slice(0, 60), id, null, (det || p).slice(0, 1000), s.id).catch(() => {});
  } catch { /* لا يعطّل الطلب */ } };
  const routes = [];
  const route = (method, path, opts, fn) => { if (typeof opts === "function") { fn = opts; opts = {}; } routes.push({ method, re: new RegExp("^" + path.replace(/:(\w+)/g, "(?<$1>[^/]+)") + "$"), opts, fn }); };

  route("GET", "/api/health", { public: true }, async () => {
    const check = await one("SELECT 1 AS ok");
    if (!check?.ok) throw new Error("Database health check failed");
    return { status: "ok" };
  });

  route("POST", "/api/auth/login", { public: true }, async ({ body, ip, res, req }) => {
    const username = String(body.username || "").trim().toLowerCase().slice(0, 80), password = String(body.password || "").slice(0, 200);
    const wait = loginGuard.wait(ip, username);
    if (wait) throw new HttpError(429, `محاولات كثيرة خاطئة. حاول بعد ${Math.ceil(wait / 60)} دقيقة`);
    const a = (await one("SELECT * FROM accounts WHERE username=?", username));
    const ok = verifyPassword(password, a?.password_hash ?? DUMMY_HASH);
    if (!a || a.disabled || !ok) { loginGuard.fail(ip, username); throw new HttpError(401, "اسم المستخدم أو كلمة المرور غير صحيحة"); }
    if (a.totp_enabled) {
      const otp = String(body.otp || "").trim();
      if (!otp) return { needOtp: true };
      let good = verifyTotp(a.totp_secret, otp);
      if (!good) { const codes = JSON.parse(a.totp_recovery || "[]"), h = sha256(otp.toLowerCase().replace(/[\s-]/g, "")), i = codes.indexOf(h); if (i >= 0) { codes.splice(i, 1); await run("UPDATE accounts SET totp_recovery=? WHERE id=?", JSON.stringify(codes), a.id); good = true; } }
      if (!good) { loginGuard.fail(ip, username); throw new HttpError(401, "رمز التحقق غير صحيح"); }
    }
    loginGuard.ok(username);
    const token = await startSession(req, res, a, body.remember === true || body.client === "app", ip);
    return { user: publicUser(a), ...(body.client === "app" ? { token } : {}) };
  });
  /* ───── التحقق بخطوتين (TOTP): Google/Microsoft Authenticator, Authy, Duo Mobile ... ───── */
  route("POST", "/api/auth/2fa/setup", async ({ user }) => {
    const a = await one("SELECT * FROM accounts WHERE id=?", user.id); if (a.totp_enabled) throw bad("التحقق بخطوتين مفعّل بالفعل");
    const secret = newSecret(); await run("UPDATE accounts SET totp_secret=? WHERE id=?", secret, user.id);
    return { secret, uri: otpauthUri(secret, a.username) };
  });
  route("POST", "/api/auth/2fa/enable", async ({ body, user }) => {
    const a = await one("SELECT * FROM accounts WHERE id=?", user.id); if (!a.totp_secret) throw bad("ابدأ الإعداد أولًا");
    if (!verifyTotp(a.totp_secret, body.code)) {
      const c = String(body.code || "").replace(/\s/g, ""); let skew = null;
      for (let k = -20; k <= 20 && skew === null; k++) if (k && totpAt(a.totp_secret, Date.now() + k * 30000) === c) skew = k;
      throw bad(skew !== null ? `الرمز صحيح لكن توقيت هاتفك يختلف عن السيرفر بنحو ${Math.abs(skew) * 30} ثانية — فعّل «ضبط التاريخ والوقت تلقائيًا» في الهاتف ثم أعد المحاولة` : /^\d{6}$/.test(c) ? "الرمز غير صحيح — تأكد أنك مسحت QR الخاص بهذه المحاولة (لو كررت الإعداد فاحذف الحساب القديم من التطبيق) وأن وقت الهاتف تلقائي" : "اكتب الرمز المكوّن من 6 أرقام كما يظهر في التطبيق");
    }
    const plain = Array.from({ length: 8 }, () => randomBytes(5).toString("hex")); await run("UPDATE accounts SET totp_enabled=1, totp_recovery=? WHERE id=?", JSON.stringify(plain.map(c => sha256(c))), user.id);
    return { ok: true, recoveryCodes: plain.map(c => `${c.slice(0, 5)}-${c.slice(5)}`) };
  });
  route("POST", "/api/auth/2fa/disable", async ({ body, user }) => {
    const a = await one("SELECT * FROM accounts WHERE id=?", user.id);
    if (!verifyPassword(String(body.password || ""), a.password_hash)) throw bad("كلمة المرور غير صحيحة");
    if (a.totp_enabled && !verifyTotp(a.totp_secret, body.code)) throw bad("رمز التحقق غير صحيح");
    await run("UPDATE accounts SET totp_enabled=0, totp_secret=NULL, totp_recovery=NULL WHERE id=?", user.id); return { ok: true };
  });
  route("POST", "/api/accounts/:id/2fa-reset", { cap: "*" }, async ({ params }) => { await run("UPDATE accounts SET totp_enabled=0, totp_secret=NULL, totp_recovery=NULL WHERE id=?", intId(params.id)); return { ok: true }; });
  route("POST", "/api/auth/logout", { public: true }, async ({ req, res }) => { const t = tokenFrom(req); if (t) (await run("DELETE FROM sessions WHERE id=?", sha256(t))); clearCookie(req, res); return { ok: true }; });
  route("GET", "/api/auth/me", { public: true }, async ({ session }) => ({ user: session ? publicUser(session) : null }));
  route("POST", "/api/auth/change-password", async ({ body, user, req, res, ip }) => {
    const a = (await one("SELECT * FROM accounts WHERE id=?", user.id));
    if (!verifyPassword(String(body.currentPassword || ""), a.password_hash)) throw new HttpError(400, "كلمة المرور الحالية غير صحيحة");
    const p = passwordProblem(body.newPassword); if (p) throw bad(p);
    if (body.newPassword === body.currentPassword) throw bad("كلمة المرور الجديدة يجب أن تختلف عن الحالية");
    (await run("UPDATE accounts SET password_hash=?, must_change_password=0 WHERE id=?", hashPassword(body.newPassword), user.id));
    (await run("DELETE FROM sessions WHERE account_id=?", user.id));          // إنهاء كل الجلسات القديمة
    const token = await startSession(req, res, a, !!tokenFrom(req) && !!req.headers.authorization, ip);
    return { ok: true, token: req.headers.authorization ? token : undefined };
  });

  /* الحسابات */
  const salaryAmount = value => {
    if (value == null || value === "") throw bad("الراتب الأساسي يجب أن يكون رقمًا غير سالب");
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount < 0 || amount > 9_999_999_999.99) throw bad("الراتب الأساسي يجب أن يكون رقمًا غير سالب ضمن الحد المسموح");
    return money(amount);
  };
  route("GET", "/api/accounts", { cap: "accounts.list" }, async ({ user }) => {
    const rows = (await q("SELECT * FROM accounts ORDER BY role, display_name"));
    return rows.filter(a => user.role === "admin" || a.role === "technician").map(a => { const out = { ...publicUser(a), disabled: !!a.disabled }; if (user.role === "admin") { out.baseSalary = a.base_salary; out.lastSeenAt = a.last_seen_at; } else { delete out.phone; } return out; });
  });
  route("GET", "/api/accounts/salaries", { cap: "salary_manage" }, async () => {
    const rows = await q("SELECT id, display_name, role, disabled, base_salary FROM accounts WHERE role<>'admin' ORDER BY role, display_name");
    return rows.map(a => ({ id: a.id, displayName: a.display_name, role: a.role, roleLabel: ROLE_LABELS[a.role], disabled: !!a.disabled, baseSalary: a.base_salary }));
  });
  route("POST", "/api/accounts", { cap: "*" }, async ({ body }) => {
    const username = need(body.username, "اسم المستخدم", 80).toLowerCase();
    if (!/^[a-z0-9._-]{3,80}$/.test(username)) throw bad("اسم المستخدم: حروف إنجليزية وأرقام و . _ - فقط (3 على الأقل)");
    if (!ROLES.includes(body.role)) throw bad("الدور غير صالح");
    const p = passwordProblem(body.password); if (p) throw bad(p);
    const salary = body.baseSalary == null ? 0 : salaryAmount(body.baseSalary);
    if ((await one("SELECT 1 x FROM accounts WHERE username=?", username))) throw new HttpError(409, "اسم المستخدم مستخدم بالفعل");
    const r = (await run("INSERT INTO accounts (username,password_hash,display_name,role,phone,base_salary,must_change_password) VALUES (?,?,?,?,?,?,1)", username, hashPassword(body.password), need(body.displayName, "الاسم", 160), body.role, str(body.phone, 40), salary));
    if (Array.isArray(body.permissions) && !["admin", "technician"].includes(body.role)) (await run("UPDATE accounts SET perms=? WHERE id=?", JSON.stringify(diffPerms(body.role, body.permissions.filter(k => PERM_KEYS.includes(k)))), Number(r.lastInsertRowid)));
    return { id: Number(r.lastInsertRowid) };
  });
  route("PATCH", "/api/accounts/:id", { cap: "*" }, async ({ params, body, user }) => {
    const id = intId(params.id), a = (await one("SELECT * FROM accounts WHERE id=?", id)); if (!a) throw notFound("الحساب غير موجود");
    if (id === user.id && (body.disabled === true || (body.role && body.role !== "admin"))) throw bad("لا يمكنك تعطيل حسابك أو تغيير دورك");
    if (body.role && !ROLES.includes(body.role)) throw bad("الدور غير صالح");
    await tx(db, async () => {
      if (body.displayName != null) (await run("UPDATE accounts SET display_name=? WHERE id=?", need(body.displayName, "الاسم", 160), id));
      if (body.role) { const before = (await one("SELECT role FROM accounts WHERE id=?", id)); (await run("UPDATE accounts SET role=? WHERE id=?", body.role, id)); if (before && before.role !== body.role && !Array.isArray(body.permissions)) (await run("UPDATE accounts SET perms=NULL WHERE id=?", id)); }
      if (Array.isArray(body.permissions)) { const cur = (await one("SELECT role FROM accounts WHERE id=?", id)), role = body.role || cur.role; if (!["admin", "technician"].includes(role)) (await run("UPDATE accounts SET perms=? WHERE id=?", JSON.stringify(diffPerms(role, body.permissions.filter(k => PERM_KEYS.includes(k)))), id)); }
      if (body.phone !== undefined) (await run("UPDATE accounts SET phone=? WHERE id=?", str(body.phone, 40), id));
      if (body.baseSalary != null) (await run("UPDATE accounts SET base_salary=? WHERE id=?", salaryAmount(body.baseSalary), id));
      if (body.disabled != null) { (await run("UPDATE accounts SET disabled=? WHERE id=?", body.disabled ? 1 : 0, id)); if (body.disabled) (await run("DELETE FROM sessions WHERE account_id=?", id)); }
      if (body.password) { const p = passwordProblem(body.password); if (p) throw bad(p); (await run("UPDATE accounts SET password_hash=?, must_change_password=1 WHERE id=?", hashPassword(body.password), id)); (await run("DELETE FROM sessions WHERE account_id=?", id)); }
    });
    return { ok: true };
  });
  route("PATCH", "/api/accounts/:id/salary", { cap: "salary_manage" }, async ({ params, body, user }) => {
    const id = intId(params.id), salary = salaryAmount(body.baseSalary);
    const account = await one("SELECT id, role, base_salary FROM accounts WHERE id=?", id);
    if (!account) throw notFound("الحساب غير موجود");
    if (account.role === "admin") throw forbidden("لا يمكن تعديل راتب حساب مدير النظام من هذه الصلاحية");
    await tx(db, async () => {
      await run("UPDATE accounts SET base_salary=? WHERE id=?", salary, id);
      await run("INSERT INTO audit (action,entity,entity_id,amount,details,actor_id) VALUES ('salary_update','account',?,?,?,?)", id, salary, `تعديل الراتب الأساسي من ${Number(account.base_salary) || 0} إلى ${salary}`, user.id);
    });
    return { ok: true, baseSalary: salary };
  });

  /* قائمة الصلاحيات المتاحة + افتراضي كل دور (لشاشة المستخدمين) */
  route("GET", "/api/permissions", { cap: "*" }, async () => ({ perms: PERMS.map(p => ({ key: p.key, label: p.label })), roleDefaults: ROLE_PERMS }));

  /* كتالوج الماركات والموديلات */
  route("GET", "/api/catalog", { cap: "catalog.read" }, async () => {
    const brands = await q("SELECT * FROM brands WHERE active=1 ORDER BY name");
    return Promise.all(brands.map(async b => ({
      id: b.id, name: b.name, productType: b.product_type, hasLogo: !!b.logo_path, color: b.color || null,
      models: await q("SELECT id,name FROM models WHERE brand_id=? AND active=1 ORDER BY name", b.id),
    })));
  });
  route("POST", "/api/catalog/brands", { cap: "*" }, async ({ body }) => { try { return { id: Number((await run("INSERT INTO brands (name,product_type) VALUES (?,?)", need(body.name, "الماركة", 120), PRODUCT_TYPES.includes(body.productType) ? body.productType : null)).lastInsertRowid) }; } catch { throw new HttpError(409, "الماركة موجودة بالفعل"); } });
  route("POST", "/api/catalog/models", { cap: "*" }, async ({ body }) => { const bid = intId(body.brandId); if (!(await one("SELECT 1 x FROM brands WHERE id=?", bid))) throw notFound("الماركة غير موجودة"); try { return { id: Number((await run("INSERT INTO models (brand_id,name) VALUES (?,?)", bid, need(body.name, "الموديل", 120))).lastInsertRowid) }; } catch { throw new HttpError(409, "الموديل موجود بالفعل"); } });

  /* البلاغات */
  const orderOut = o => ({ id: o.id, isUrgent: !!o.is_urgent, orderNumber: Number(o.order_number ?? o.id), externalId: o.external_id, globalVisitNumber: o.global_visit_number, customerName: o.customer_name, phone1: o.phone1, phone2: o.phone2, email: o.email, address: o.address, locationUrl: o.location_url, productType: o.product_type, visitType: o.visit_type, brand: o.brand, model: o.model, applianceType: o.appliance_type, reportedFault: o.reported_fault, serialNumber: o.serial_number, status: o.status, statusLabel: STATUS_LABELS[o.status] || o.status, assignedTo: o.assigned_to, technicianName: o.technician_name ?? null, scheduledFor: o.scheduled_for, notes: o.notes, createdAt: o.created_at, openedAt: o.opened_at });
  const ORDER_SELECT = "SELECT o.*, t.display_name AS technician_name FROM orders o LEFT JOIN accounts t ON t.id=o.assigned_to";

  function validateOrder(b) {
    const out = { customer_name: need(b.customerName, "اسم العميل", 180), phone1: str(b.phone1, 40), phone2: str(b.phone2, 40), email: str(b.email, 255), address: str(b.address, 600), location_url: str(b.locationUrl, 600), product_type: str(b.productType, 120), visit_type: b.visitType === "installation" ? "installation" : "maintenance", brand: str(b.brand, 120), appliance_type: str(b.applianceType, 120), reported_fault: str(b.reportedFault, 200), model: str(b.model, 120), serial_number: str(b.serialNumber, 120), global_visit_number: str(b.globalVisitNumber, 120), external_id: str(b.externalId, 120), scheduled_for: dateOnly(b.scheduledFor), notes: str(b.notes, 2000) };
    if (!out.phone1 && !out.phone2) throw bad("رقم هاتف واحد على الأقل مطلوب");
    if (out.location_url && !/^https?:\/\//i.test(out.location_url)) throw bad("رابط الموقع يجب أن يبدأ بـ http أو https");
    out.serial_key = normalizeSerial(out.serial_number) || null;
    return out;
  }
  /** مطابقات محتملة للمراجعة فقط: لا تمنع إنشاء البلاغ */
  async function possibleDuplicates(o, excludeId = 0) {
    const out = [];
    for (const r of (await q(`SELECT * FROM orders WHERE id<>? AND ((phone1<>'' AND phone1 IN (?,?)) OR (phone2<>'' AND phone2 IN (?,?)) OR (serial_key IS NOT NULL AND CHAR_LENGTH(serial_key)>=4 AND serial_key=?)) ORDER BY id DESC LIMIT 5`, excludeId, o.phone1 ?? "-", o.phone2 ?? "-", o.phone1 ?? "-", o.phone2 ?? "-", o.serial_key ?? "-"))) {
      const reasons = []; if ([o.phone1, o.phone2].some(p => p && (p === r.phone1 || p === r.phone2))) reasons.push("الهاتف"); if (o.serial_key && o.serial_key === r.serial_key) reasons.push("السيريال");
      out.push({ id: r.id, orderNumber: Number(r.order_number ?? r.id), customerName: r.customer_name, status: r.status, statusLabel: STATUS_LABELS[r.status], createdAt: r.created_at, reasons });
    }
    return out;
  }

  route("GET", "/api/orders", { cap: "orders.read" }, async ({ query }) => {
    const where = [], p = [];
    if (query.status && query.status !== "all") { where.push("o.status=?"); p.push(query.status); }
    if (query.technician) { where.push("o.assigned_to=?"); p.push(intId(query.technician)); }
    if (query.unassigned === "1") where.push("o.assigned_to IS NULL");
    if (query.f === "unassigned") where.push("o.assigned_to IS NULL AND o.status='new'");
    else if (query.f === "overdue") { where.push("o.status IN ('new','assigned') AND o.created_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? HOUR)"); p.push(Math.min(720, Math.max(1, Number(await setting("overdue_threshold_hours", "24")) || 24))); }
    else if (query.f === "today") { where.push("o.scheduled_for=? AND o.status NOT IN ('completed','cancelled')"); p.push(localToday()); }
    else if (query.f === "unopened") where.push("o.status='assigned' AND o.opened_at IS NULL");
    else if (query.f === "open") where.push("o.status IN ('assigned','opened','in_progress','needs_parts','parts_available')");
    // نطاق التاريخ (موعد الزيارة، وإن لم يوجد فتاريخ إنشاء البلاغ): لمراجعة زيارات قديمة مفتوحة أو قادمة
    const DAY = "COALESCE(o.scheduled_for, DATE(o.created_at))";
    if (query.date) { where.push(`${DAY}=?`); p.push(dateOnly(query.date)); }
    if (query.from) { where.push(`${DAY}>=?`); p.push(dateOnly(query.from)); }
    if (query.to) { where.push(`${DAY}<=?`); p.push(dateOnly(query.to)); }
    if (query.when === "upcoming") { where.push(`${DAY}>?`); p.push(localToday()); }
    else if (query.when === "past_open") { where.push(`${DAY}<? AND o.status NOT IN ('completed','cancelled','pending_followup')`); p.push(localToday()); }
    // العرض الافتراضي للتوزيع: الزيارات المنتهية تظهر حتى نهاية يومها فقط ثم تختفي (تبقى في الأرشيف)
    if (query.hideDone === "1" && !query.search) { where.push("(o.status NOT IN ('completed','cancelled','pending_followup') OR o.updated_at >= ?)"); p.push(localDayStartUtc()); }
    if (query.search) { const s = `%${String(query.search).slice(0, 80)}%`; where.push("(o.customer_name LIKE ? OR o.phone1 LIKE ? OR o.phone2 LIKE ? OR o.serial_number LIKE ? OR o.global_visit_number LIKE ? OR o.address LIKE ? OR CAST(o.order_number AS CHAR)=? OR CAST(o.id AS CHAR)=?)"); p.push(s, s, s, s, s, s, String(query.search).trim(), String(query.search).trim()); }
    const rawLimit = Number(query.limit), rawOffset = Number(query.offset);
    const limit = Number.isFinite(rawLimit) ? Math.min(500, Math.max(1, Math.trunc(rawLimit))) : 200;
    const offset = Number.isFinite(rawOffset) ? Math.min(2_147_483_647, Math.max(0, Math.trunc(rawOffset))) : 0;
    const total = (await one(`SELECT COUNT(*) n FROM orders o ${where.length ? "WHERE " + where.join(" AND ") : ""}`, ...p)).n;
    const rows = (await q(`${ORDER_SELECT} ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY o.is_urgent DESC, CASE WHEN o.assigned_to IS NULL AND o.status NOT IN ('completed','cancelled','pending_followup') THEN 0 WHEN o.assigned_to IS NULL THEN 1 ELSE 2 END, CASE WHEN o.status IN ('new','needs_parts','pending_followup') THEN 0 ELSE 1 END, o.id DESC LIMIT ${limit} OFFSET ${offset}`, ...p));
    return { total, items: rows.map(orderOut) };
  });
  route("POST", "/api/orders", { cap: "orders.write" }, async ({ body, user }) => {
    const o = validateOrder(body);
    const dup = (await possibleDuplicates(o));
    if (dup.length && body.confirmDuplicates !== true) return { needsConfirmation: true, duplicates: dup };
    const created = await tx(db, async () => {
      const orderNumber = await nextOrderNumber();
      const r = (await run(`INSERT INTO orders (order_number,external_id,customer_name,phone1,phone2,email,address,location_url,product_type,visit_type,brand,appliance_type,reported_fault,model,serial_number,serial_key,global_visit_number,scheduled_for,notes,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, orderNumber, o.external_id, o.customer_name, o.phone1, o.phone2, o.email, o.address, o.location_url, o.product_type, o.visit_type, o.brand, o.appliance_type, o.reported_fault, o.model, o.serial_number, o.serial_key, o.global_visit_number, o.scheduled_for, o.notes, user.id));
      const id = Number(r.lastInsertRowid); (await event({ orderId: id, user, type: "order_created", to: "new" })); return { id, orderNumber };
    });
    return { ...created, duplicates: dup };
  });
  route("GET", "/api/orders/mine", { cap: "mine" }, async ({ user }) => {
    const rows = (await q(`${ORDER_SELECT} WHERE o.assigned_to=? AND o.status IN ('assigned','opened','in_progress','needs_parts','parts_available') ORDER BY o.is_urgent DESC, COALESCE(o.scheduled_for,'9999') , o.id DESC`, user.id));
    const done = (await one("SELECT COUNT(*) n FROM visits WHERE technician_id=? AND status IN ('completed','pending_followup') AND submitted_at>=?", user.id, localDayStartUtc())).n;
    const hrs = Math.min(720, Math.max(1, Number(await setting("overdue_threshold_hours", "24")) || 24)), cut = Date.now() - hrs * 3600e3;
    const isOver = r => ["new", "assigned"].includes(r.status) && (r.created_at instanceof Date ? r.created_at.getTime() : Date.parse(String(r.created_at).replace(" ", "T") + "Z")) < cut;
    /* التحميل عند فتح التطبيق = استلام تلقائي (بدون إذن مسبق من الفني) */
    const fresh = rows.filter(r => !r.opened_at);
    for (const r of fresh) { await run("UPDATE orders SET opened_at=CURRENT_TIMESTAMP, status=CASE WHEN status='assigned' THEN 'opened' ELSE status END WHERE id=? AND opened_at IS NULL", r.id); await event({ orderId: r.id, user, type: "technician_received", from: r.status, to: r.status === "assigned" ? "opened" : r.status, details: "تم تحميل البلاغ على جهاز الفني" }); if (r.status === "assigned") r.status = "opened"; r.opened_at = new Date().toISOString(); }
    return { items: rows.map(r => ({ ...orderOut(r), overdue: isOver(r) })), doneToday: done, newIds: fresh.map(r => r.id) };
  });
  route("GET", "/api/orders/:id", {}, async ({ params, user }) => {
    const id = intId(params.id), o = (await one(`${ORDER_SELECT} WHERE o.id=?`, id)); if (!o) throw notFound("البلاغ غير موجود");
    if (user.role === "technician" ? o.assigned_to !== user.id : !can(user, "orders.read")) throw forbidden();
    const visits = await Promise.all((await q("SELECT v.*, t.display_name AS technician_name FROM visits v JOIN accounts t ON t.id=v.technician_id WHERE v.order_id=? ORDER BY v.id DESC", id)).map(async v => ({
      id: v.id, status: v.status, statusLabel: STATUS_LABELS[v.status], technicianName: v.technician_name,
      brand: v.brand, model: v.model, actualFault: v.actual_fault, serialNumber: v.serial_number, report: v.report,
      globalVisitNumber: v.global_visit_number || o.global_visit_number, ...(await deviceDatesOut(v.serial_number, v)), customerSignatureAbsent: !!v.customer_signature_absent, customerSignatureReason: v.customer_signature_reason,
      parts: v.parts_json ? JSON.parse(v.parts_json) : [], isRepeat: !!v.is_repeat,
      postponeReason: v.postpone_reason, submittedAt: v.submitted_at,
      files: (await q("SELECT id,kind,file_name,mime FROM visit_files WHERE visit_id=?", v.id)).map(f => ({ id: f.id, kind: f.kind, name: f.file_name, mime: f.mime, url: `/api/files/${f.id}` })),
      comments: await q("SELECT c.body,c.author_role,c.created_at,a.display_name author FROM visit_comments c JOIN accounts a ON a.id=c.author_id WHERE c.visit_id=? ORDER BY c.id", v.id),
    })));
    const timeline = user.role === "technician" ? [] : (await q("SELECT e.type,e.from_status,e.to_status,e.details,e.created_at,e.actor_role,a.display_name actor FROM events e LEFT JOIN accounts a ON a.id=e.actor_id WHERE e.order_id=? ORDER BY e.id DESC LIMIT 60", id));
    return { order: orderOut(o), visits, timeline, history: user.role === "technician" ? [] : (await possibleDuplicates({ phone1: o.phone1, phone2: o.phone2, serial_key: o.serial_key }, id)) };
  });
  route("POST", "/api/orders/:id/assign", { cap: "orders.assign" }, async ({ params, body, user }) => {
    const id = intId(params.id), o = (await one("SELECT * FROM orders WHERE id=?", id)); if (!o) throw notFound("البلاغ غير موجود");
    const t = (await one("SELECT * FROM accounts WHERE id=? AND role='technician' AND disabled=0", intId(body.technicianId))); if (!t) throw bad("اختر فنيًا نشطًا");
    if (["completed", "cancelled", "pending_followup"].includes(o.status)) throw bad("لا يمكن توزيع بلاغ مغلق");
    const sched = body.scheduledFor !== undefined ? dateOnly(body.scheduledFor) : o.scheduled_for;
    const to = o.status === "needs_parts" || o.status === "parts_available" ? o.status : "assigned";
    await tx(db, async () => {
      await run("UPDATE orders SET assigned_to=?, assigned_at=CURRENT_TIMESTAMP, status=?, scheduled_for=?, opened_at=NULL, updated_at=CURRENT_TIMESTAMP WHERE id=?", t.id, to, sched, id);
      await event({ orderId: id, user, type: "assigned", from: o.status, to, details: `إلى ${t.display_name}` });
      await run("INSERT INTO notifications (recipient_id,type,title,message) VALUES (?,?,?,?)", t.id, "order_assigned", "بلاغ جديد", `بلاغ #${o.order_number ?? id} · ${o.customer_name}${sched ? ` · الموعد ${sched}` : ""}`);
    });
    return { ok: true };
  });
  route("POST", "/api/orders/assign-bulk", { cap: "orders.assign" }, async ({ body, user }) => {
    let ids;
    try { ids = [...new Set((Array.isArray(body.orderIds) ? body.orderIds : []).map(intId))]; }
    catch { throw bad("قائمة البلاغات المحددة غير صالحة"); }
    if (!ids.length || ids.length > 100) throw bad("اختر من بلاغ واحد إلى 100 بلاغ للتوزيع");
    const technicianId = intId(body.technicianId), scheduledFor = body.scheduledFor !== undefined ? dateOnly(body.scheduledFor) : undefined;
    const technician = await one("SELECT id,display_name FROM accounts WHERE id=? AND role='technician' AND disabled=0", technicianId);
    if (!technician) throw bad("اختر فنيًا نشطًا");
    return tx(db, async () => {
      const rows = await q(`SELECT id,order_number,customer_name,status,scheduled_for FROM orders WHERE id IN (${ids.map(() => "?").join(",")})`, ...ids);
      if (rows.length !== ids.length) throw notFound("بعض البلاغات المحددة غير موجودة");
      const closed = rows.find(o => ["completed", "cancelled", "pending_followup"].includes(o.status));
      if (closed) throw bad(`لا يمكن توزيع البلاغ المغلق #${closed.order_number ?? closed.id}`);
      for (const o of rows) {
        const to = ["needs_parts", "parts_available"].includes(o.status) ? o.status : "assigned";
        const date = scheduledFor === undefined ? o.scheduled_for : scheduledFor;
        await run("UPDATE orders SET assigned_to=?,assigned_at=CURRENT_TIMESTAMP,status=?,scheduled_for=?,opened_at=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?", technicianId, to, date, o.id);
        await event({ orderId: o.id, user, type: "assigned", from: o.status, to, details: `توزيع جماعي إلى ${technician.display_name}` });
        await run("INSERT INTO notifications (recipient_id,type,title,message) VALUES (?,?,?,?)", technicianId, "order_assigned", "بلاغ جديد", `بلاغ #${o.order_number ?? o.id} · ${o.customer_name}${date ? ` · الموعد ${date}` : ""}`);
      }
      return { ok: true, assigned: rows.length, technician: technician.display_name };
    });
  });
  /* تعديل بيانات البلاغ (بدل الحذف وإعادة الرفع) */
  route("PATCH", "/api/orders/:id", { cap: "orders.write" }, async ({ params, body, user }) => {
    const id = intId(params.id), cur = await one("SELECT * FROM orders WHERE id=?", id); if (!cur) throw notFound("البلاغ غير موجود");
    const o = validateOrder({ ...{ customerName: cur.customer_name, phone1: cur.phone1, phone2: cur.phone2, email: cur.email, address: cur.address, locationUrl: cur.location_url, productType: cur.product_type, visitType: cur.visit_type, brand: cur.brand, applianceType: cur.appliance_type, reportedFault: cur.reported_fault, model: cur.model, serialNumber: cur.serial_number, globalVisitNumber: cur.global_visit_number, externalId: cur.external_id, scheduledFor: cur.scheduled_for, notes: cur.notes }, ...body });
    const dup = await possibleDuplicates(o, id);
    if (dup.length && body.confirmDuplicates !== true && (o.serial_key !== cur.serial_key || o.phone1 !== cur.phone1 || o.phone2 !== cur.phone2)) return { needsConfirmation: true, duplicates: dup };
    await run("UPDATE orders SET customer_name=?,phone1=?,phone2=?,email=?,address=?,location_url=?,product_type=?,visit_type=?,brand=?,appliance_type=?,reported_fault=?,model=?,serial_number=?,serial_key=?,global_visit_number=?,external_id=?,scheduled_for=?,notes=?,updated_at=CURRENT_TIMESTAMP WHERE id=?", o.customer_name, o.phone1, o.phone2, o.email, o.address, o.location_url, o.product_type, o.visit_type, o.brand, o.appliance_type, o.reported_fault, o.model, o.serial_number, o.serial_key, o.global_visit_number, o.external_id, o.scheduled_for, o.notes, id);
    await event({ orderId: id, user, type: "order_edited", details: "تعديل بيانات البلاغ" });
    if (cur.assigned_to && cur.status !== "completed") await run("INSERT INTO notifications (recipient_id,type,title,message) VALUES (?,?,?,?)", cur.assigned_to, "order_updated", "تم تعديل بلاغ", `تم تعديل بيانات بلاغ #${cur.order_number ?? id} · ${o.customer_name}`);
    return { ok: true };
  });
  route("DELETE", "/api/orders/:id", { cap: "*" }, async ({ params, user }) => {
    const id = intId(params.id), o = (await one("SELECT * FROM orders WHERE id=?", id)); if (!o) throw notFound("البلاغ غير موجود");
    try { const vs = await q("SELECT * FROM visits WHERE order_id=?", id); await run("INSERT INTO recycle_bin (entity,ref_id,title,data_json,deleted_by) VALUES ('order',?,?,?,?)", id, `#${id} ${o.customer_name}`, JSON.stringify({ order: o, visits: vs }), user.id); } catch {}
    (await run("DELETE FROM orders WHERE id=?", id)); (await event({ user, type: "order_deleted", details: `#${id} ${o.customer_name}` })); return { ok: true };
  });

  /* إغلاق الزيارة (الفني) */
  /* تواريخ التركيب والشراء المرتبطة بسيريال الجهاز */
  const deviceDatesOut = async (serial, v = {}) => {
    const key = normalizeSerial(serial), d = key.length >= 4 ? await one("SELECT install_date,purchase_date FROM device_dates WHERE serial_key=?", key) : null;
    return { installDate: d?.install_date || v.install_date || null, purchaseDate: d?.purchase_date || v.purchase_date || null };
  };
  route("GET", "/api/devices/lookup", {}, async ({ query, user }) => {
    const serial = str(query.serial, 180) || "", key = normalizeSerial(serial), d = key.length >= 4 ? await one("SELECT * FROM device_dates WHERE serial_key=?", key) : null;
    const k = key.length >= 4 ? await one("SELECT brand, model, appliance_type, product_type FROM orders WHERE serial_key=? AND brand IS NOT NULL ORDER BY id DESC LIMIT 1", key) : null;
    return { known: k ? { brand: k.brand, model: k.model, applianceType: k.appliance_type, productType: k.product_type } : null, found: !!d, serialNumber: d?.serial_number || serial, installDate: d?.install_date || null, purchaseDate: d?.purchase_date || null, canEdit: can(user, "device_dates") };
  });
  route("PUT", "/api/devices/dates", { cap: "device_dates" }, async ({ body, user }) => {
    const serial = need(body.serialNumber, "السيريال", 180), key = normalizeSerial(serial); if (key.length < 4) throw bad("سيريال غير صالح");
    const install = dateOnly(body.installDate), purchase = dateOnly(body.purchaseDate);
    for (const [v, n] of [[install, "التركيب"], [purchase, "الشراء"]]) if (v && v > dayStr()) throw bad(`تاريخ ${n} لا يمكن أن يكون في المستقبل`);
    if (await one("SELECT 1 x FROM device_dates WHERE serial_key=?", key)) await run("UPDATE device_dates SET install_date=?, purchase_date=?, updated_by=?, updated_at=CURRENT_TIMESTAMP WHERE serial_key=?", install, purchase, user.id, key);
    else await run("INSERT INTO device_dates (serial_key,serial_number,install_date,purchase_date,created_by,updated_by) VALUES (?,?,?,?,?,?)", key, serial, install, purchase, user.id, user.id);
    return { ok: true, installDate: install, purchaseDate: purchase };
  });

  route("POST", "/api/orders/:id/visit", { cap: "mine", maxBody: 40e6 }, async ({ params, body, user }) => {
    const id = intId(params.id), o = (await one("SELECT * FROM orders WHERE id=? AND assigned_to=?", id, user.id)); if (!o) throw notFound("الطلب غير موجود ضمن شغلك");
    if (!["assigned", "opened", "in_progress", "parts_available", "needs_parts"].includes(o.status)) throw new HttpError(409, "تم إغلاق هذه الزيارة بالفعل");
    const status = body.status; if (!["completed", "not_completed", "postponed", "cancelled", "needs_parts"].includes(status)) throw bad("حالة الزيارة غير صالحة");
    const brand = need(body.brand, "ماركة الجهاز", 120), model = need(body.model, "موديل الجهاز", 120), report = str(body.report, 4000) || "";
    const serial = str(body.serialNumber, 180) || o.serial_number;
    const signatureAbsent = body.signatureAbsent === true;
    const signatureAbsenceReason = (str(body.signatureAbsenceReason, 1000) || "").trim();
    if (["completed", "not_completed", "needs_parts"].includes(status) && report.length < 3) throw bad("اكتب تقريرًا مختصرًا لهذه الحالة");
    const parts = (Array.isArray(body.parts) ? body.parts : []).slice(0, 40).map(p => ({ itemName: need(p.itemName, "اسم القطعة", 160), qty: Math.min(9999, Math.max(1, Math.trunc(Number(p.qty) || 0))), unitPrice: Math.max(0, Number(p.unitPrice) || 0), fromCustody: p.fromCustody === true, toWaste: p.toWaste === true, replaced: p.replaced === true }));
    if (status === "needs_parts" && !parts.length) throw bad("اكتب قطعة غيار واحدة على الأقل");
    const resched = dateOnly(body.rescheduleDate);
    if (status === "postponed" && (!resched || !str(body.postponeReason))) throw bad("التأجيل يحتاج تاريخًا وسببًا واضحًا");
    const files = (Array.isArray(body.files) ? body.files : []).slice(0, 14).map(f => {
      const m = String(f.dataBase64 || "").match(/^data:([^;]+);base64,(.+)$/s), mime = m?.[1] || f.mime, buf = Buffer.from(m?.[2] || f.dataBase64 || "", "base64");
      if (!MIME_OK[mime]) throw bad("نوع الملف غير مسموح (صور JPG/PNG/WebP أو فيديو MP4/WebM/MOV)");
      if (buf.length > 25e6 || buf.length < 100) throw bad("حجم الملف غير مقبول");
      return { mime, buf, kind: ["serial", "replaced_part", "after_repair", "customer_signature", "visit_summary"].includes(f.kind) ? f.kind : "after_repair", name: String(f.fileName || "file").replace(/[^\w.؀-ۿ-]/g, "_").slice(0, 80) };
    });
    const needApproval = (await setting("followup_approval_required", "true")) === "true";
    if (status === "completed" && !files.some(f => f.kind === "serial" && f.mime.startsWith("image/"))) throw bad("أرفق صورة للسيريال قبل إتمام الزيارة");
    if (signatureAbsent && signatureAbsenceReason.length < 4) throw bad("اكتب سبب عدم الحصول على توقيع العميل");
    if (!files.some(f => f.kind === "visit_summary" && f.mime.startsWith("image/"))) throw bad("تعذر تجهيز صورة ملخص الزيارة؛ أعد المحاولة");
    const recorded = status === "completed" ? (needApproval ? "pending_followup" : "completed") : status === "cancelled" ? "pending_followup" : status;
    const windowDays = Math.min(365, Math.max(1, Number((await setting("repeat_window_days", "7")))));
    const key = normalizeSerial(serial);
    const isRepeat = status === "completed" && key.length >= 4 && !!(await one(`SELECT 1 x FROM visits v JOIN orders od ON od.id=v.order_id WHERE v.order_id<>? AND upper(replace(replace(coalesce(v.serial_number,od.serial_number,''),'-',''),' ',''))=? AND v.status IN ('completed','pending_followup') AND v.submitted_at >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? DAY)`, id, key, windowDays));
    // تواريخ التركيب/الشراء تُحفظ مع سيريال الجهاز: أول إدخال فقط، وبعدها لا يغيّرها الفني (يعدلها من يملك صلاحية device_dates)
    const reqInstall = dateOnly(body.installDate), reqPurchase = dateOnly(body.purchaseDate);
    for (const [v, n] of [[reqInstall, "التركيب"], [reqPurchase, "الشراء"]]) if (v && v > dayStr()) throw bad(`تاريخ ${n} لا يمكن أن يكون في المستقبل`);
    if (reqInstall && reqPurchase && reqInstall < reqPurchase) throw bad("تاريخ التركيب لا يسبق تاريخ الشراء");
    const dev = key.length >= 4 ? await one("SELECT * FROM device_dates WHERE serial_key=?", key) : null;
    const installDate = dev?.install_date || reqInstall || null, purchaseDate = dev?.purchase_date || reqPurchase || null;
    if (status === "completed") { if (!purchaseDate) throw bad("تاريخ الشراء إجباري"); if (o.visit_type === "installation" && !installDate) throw bad("تاريخ التركيب إجباري في زيارات التركيب"); }
    const prev = ["assigned", "in_progress", "parts_available", "needs_parts"].includes(o.status) ? (await one("SELECT * FROM visits WHERE order_id=? AND technician_id=? AND status='needs_parts' ORDER BY id DESC LIMIT 1", id, user.id)) : null;
    if (status === "needs_parts" && o.status === "needs_parts" && prev) throw new HttpError(409, "تم إرسال طلب قطع الغيار بالفعل");
    const partsCost = parts.reduce((s, p) => s + p.qty * p.unitPrice, 0);
    const customerCharge = Math.max(0, num(body.customerCharge));
    if (status === "completed") for (const p of parts.filter(x => x.fromCustody || x.toWaste)) { const c = (await one("SELECT quantity FROM custody WHERE technician_id=? AND item_name=?", user.id, p.itemName)); if (!c || c.quantity < p.qty) throw bad(`العهدة غير كافية للقطعة ${p.itemName}`); }
    const pricing = (await loadPricing());
    const techPrice = rateFor(pricing, "technician", o.product_type, o.visit_type, status), companyPrice = rateFor(pricing, "company", o.product_type, o.visit_type, status);
    const repeatDeduction = isRepeat ? rateFor(pricing, "technician", o.product_type, o.visit_type, "completed") : 0;
    const orderStatus = status === "postponed" ? "assigned" : recorded;
    const uploaded = [];
    for (const f of files) { const key = randomBytes(24).toString("hex"); await putObject(key, f.buf, f.mime); uploaded.push({ ...f, key }); }   // الرفع خارج المعاملة حتى لا تُحجز الاتصالات
    const visitId = await tx(db, async () => {
      // حماية من الإرسال المزدوج: لا يعبر إلا أول طلب يجد البلاغ ما زال مفتوحًا
      const guard = await run("UPDATE orders SET updated_at=CURRENT_TIMESTAMP WHERE id=? AND assigned_to=? AND status IN ('assigned','opened','in_progress','parts_available','needs_parts')", id, user.id);
      if (!guard.changes) throw new HttpError(409, "تم إغلاق هذه الزيارة بالفعل");
      let vid;
      if (prev) { vid = prev.id; (await run("UPDATE visits SET status=?,brand=?,model=?,serial_number=?,report=?,customer_signature_absent=?,customer_signature_reason=?,parts_json=?,parts_cost=?,is_repeat=?,postpone_reason=?,rescheduled_for=?,customer_charge=?,tech_price=?,company_price=?,repeat_deduction=?,submitted_at=CURRENT_TIMESTAMP WHERE id=?", recorded, brand, model, serial, report, signatureAbsent ? 1 : 0, signatureAbsent ? signatureAbsenceReason : null, parts.length ? JSON.stringify(parts) : prev.parts_json, partsCost, isRepeat ? 1 : 0, str(body.postponeReason), resched, customerCharge, techPrice, companyPrice, repeatDeduction, vid)); }
      else vid = Number((await run("INSERT INTO visits (order_id,technician_id,status,brand,model,actual_fault,serial_number,report,customer_signature_absent,customer_signature_reason,parts_json,parts_cost,is_repeat,postpone_reason,rescheduled_for,feedback_token,customer_charge,tech_price,company_price,repeat_deduction) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", id, user.id, recorded, brand, model, str(body.actualFault, 200), serial, report, signatureAbsent ? 1 : 0, signatureAbsent ? signatureAbsenceReason : null, parts.length ? JSON.stringify(parts) : null, partsCost, isRepeat ? 1 : 0, str(body.postponeReason), resched, newToken(), customerCharge, techPrice, companyPrice, repeatDeduction)).lastInsertRowid);
      await run("UPDATE visits SET install_date=?, purchase_date=? WHERE id=?", installDate, purchaseDate, vid);
      if (key.length >= 4 && (installDate || purchaseDate)) {
        if (dev) await run("UPDATE device_dates SET install_date=COALESCE(install_date,?), purchase_date=COALESCE(purchase_date,?), updated_at=CURRENT_TIMESTAMP WHERE serial_key=?", installDate, purchaseDate, key);
        else await run("INSERT INTO device_dates (serial_key,serial_number,install_date,purchase_date,created_by,updated_by) VALUES (?,?,?,?,?,?)", key, serial, installDate, purchaseDate, user.id, user.id);
      }
      for (const f of uploaded) await run("INSERT INTO visit_files (visit_id,kind,file_name,mime,path) VALUES (?,?,?,?,?)", vid, f.kind, f.name, f.mime, f.key);
      if (status === "completed") for (const p of parts.filter(x => x.fromCustody || x.toWaste)) {
        (await run("UPDATE custody SET quantity=quantity-?, updated_at=CURRENT_TIMESTAMP WHERE technician_id=? AND item_name=?", p.qty, user.id, p.itemName));
        if (p.toWaste) (await run("INSERT INTO waste (technician_id,order_id,visit_id,item_name,quantity,notes) VALUES (?,?,?,?,?,?)", user.id, id, vid, p.itemName, p.qty, `قطعة تالفة من زيارة ${o.customer_name}`));
        else (await run("INSERT INTO issue_logs (request_id,order_id,visit_id,technician_id,item_name,quantity,unit_price,total_cost,actor_id,kind) VALUES (NULL,?,?,?,?,?,?,?,?,'custody_use')", id, vid, user.id, p.itemName, p.qty, p.unitPrice, p.qty * p.unitPrice, user.id));
        if (p.replaced && !p.toWaste) (await run("INSERT INTO waste (technician_id,order_id,visit_id,item_name,quantity,notes) VALUES (?,?,?,?,?,?)", user.id, id, vid, p.itemName, p.qty, `قطعة مستبدلة (تالفة) في زيارة ${o.customer_name}`));
      }
      if (status === "needs_parts") {
        let rq = (await one("SELECT id FROM wh_requests WHERE order_id=? AND visit_id=? AND kind='spare_part' ORDER BY id DESC LIMIT 1", id, vid));
        if (rq) (await run("UPDATE wh_requests SET report=?, status='requested', updated_at=CURRENT_TIMESTAMP WHERE id=?", report, rq.id));
        else rq = { id: Number((await run("INSERT INTO wh_requests (order_id,visit_id,technician_id,kind,report) VALUES (?,?,?,'spare_part',?)", id, vid, user.id, report)).lastInsertRowid) };
        for (const p of parts.filter(x => !x.fromCustody)) (await run("INSERT INTO wh_lines (request_id,item_name,requested_qty) VALUES (?,?,?)", rq.id, p.itemName, p.qty));
      }
      (await run("UPDATE orders SET status=?, brand=?, model=?, serial_number=?, serial_key=?, appliance_type=COALESCE(?,appliance_type), scheduled_for=COALESCE(?,scheduled_for), updated_at=CURRENT_TIMESTAMP WHERE id=?", orderStatus, brand, model, serial, key || null, str(body.applianceType, 120), resched, id));
      (await event({ orderId: id, visitId: vid, user, type: prev ? "parts_visit_resumed" : "technician_submitted", from: o.status, to: orderStatus, details: report.slice(0, 200) }));
      return vid;
    });
    return { ok: true, visitId, isRepeat, status: recorded, orderStatus, requiresFollowup: recorded === "pending_followup" };
  });

  route("GET", "/api/files/:id", {}, async ({ params, user, res, req }) => {
    const f = (await one("SELECT f.*, v.technician_id FROM visit_files f JOIN visits v ON v.id=f.visit_id WHERE f.id=?", intId(params.id))); if (!f) throw notFound();
    if (!(user.role === "technician" ? f.technician_id === user.id : can(user, "orders.read"))) throw forbidden();
    const stored = await getObject(f.path); if (!stored) throw notFound();
    const bytes = Buffer.isBuffer(stored) ? stored : Buffer.from(stored);
    return sendBytes(req, res, bytes, { mime: f.mime, cache: "private, no-store" });
  });

  /* المتابعة */
  route("GET", "/api/followup", { cap: "followup" }, async ({ query }) => {
    const status = query.status || "pending_followup";
    const rows = (await q(`SELECT v.id visit_id, COALESCE(o.global_visit_number,v.global_visit_number) global_visit_number, v.customer_signature_absent, v.customer_signature_reason, v.status vstatus, v.report, v.is_repeat, v.submitted_at, v.brand vbrand, v.model vmodel, v.serial_number vserial, v.postpone_reason, o.*, t.display_name technician_name FROM visits v JOIN orders o ON o.id=v.order_id JOIN accounts t ON t.id=v.technician_id WHERE ${status === "all" ? "1=1" : "v.status=?"} ORDER BY v.id DESC LIMIT 300`, ...(status === "all" ? [] : [status])));
    return Promise.all(rows.map(async r => ({ visitId: r.visit_id, globalVisitNumber: r.global_visit_number, customerSignatureAbsent: !!r.customer_signature_absent, customerSignatureReason: r.customer_signature_reason, visitStatus: r.vstatus, statusLabel: STATUS_LABELS[r.vstatus], report: r.report, isRepeat: !!r.is_repeat, submittedAt: r.submitted_at, brand: r.vbrand, model: r.vmodel, serialNumber: r.vserial, postponeReason: r.postpone_reason, orderId: r.id, orderNumber: Number(r.order_number ?? r.id), customerName: r.customer_name, phone1: r.phone1, phone2: r.phone2, address: r.address, technicianName: r.technician_name, productType: r.product_type, files: (await q("SELECT id,kind,mime FROM visit_files WHERE visit_id=?", r.visit_id)).map(f => ({ id: f.id, kind: f.kind, mime: f.mime, url: `/api/files/${f.id}` })) })));
  });
  const reviewVisit = (decision) => async ({ params, body, user }) => {
    const vid = intId(params.id), v = (await one("SELECT * FROM visits WHERE id=?", vid)); if (!v) throw notFound("الزيارة غير موجودة");
    if (v.status !== "pending_followup") throw new HttpError(409, "هذه الزيارة ليست بانتظار المتابعة");
    const comment = need(body.comment, "التعليق", 4000);
    const toVisit = decision === "approve" ? "completed" : "cancelled", toOrder = toVisit;
    await tx(db, async () => {
      (await run("INSERT INTO visit_comments (visit_id,order_id,author_id,author_role,body) VALUES (?,?,?,?,?)", vid, v.order_id, user.id, user.role, comment));
      (await run("UPDATE visits SET status=? WHERE id=?", toVisit, vid));
      (await run("UPDATE orders SET status=?, updated_at=CURRENT_TIMESTAMP WHERE id=?", toOrder, v.order_id));
      (await event({ orderId: v.order_id, visitId: vid, user, type: decision === "approve" ? "followup_approved" : "followup_cancelled", from: "pending_followup", to: toOrder, details: comment }));
    });
    return { ok: true };
  };
  route("POST", "/api/visits/:id/approve", { cap: "followup" }, reviewVisit("approve"));
  route("POST", "/api/visits/:id/cancel", { cap: "followup" }, reviewVisit("cancel"));
  route("POST", "/api/visits/:id/return", { cap: "followup" }, async ({ params, body, user }) => {   // إعادة للفني لاستكمال العمل
    const vid = intId(params.id), v = (await one("SELECT * FROM visits WHERE id=?", vid)); if (!v) throw notFound();
    if (v.status !== "pending_followup") throw new HttpError(409, "هذه الزيارة ليست بانتظار المتابعة");
    const comment = need(body.comment, "سبب الإعادة", 4000);
    await tx(db, async () => { (await run("INSERT INTO visit_comments (visit_id,order_id,author_id,author_role,body) VALUES (?,?,?,?,?)", vid, v.order_id, user.id, user.role, comment)); (await run("UPDATE visits SET status='needs_parts' WHERE id=?", vid)); (await run("UPDATE orders SET status='assigned', updated_at=CURRENT_TIMESTAMP WHERE id=?", v.order_id)); (await event({ orderId: v.order_id, visitId: vid, user, type: "followup_returned", from: "pending_followup", to: "assigned", details: comment })); });
    return { ok: true };
  });
  route("GET", "/api/settings", { cap: "*" }, async () => ({ followupApprovalRequired: (await setting("followup_approval_required", "true")) === "true", repeatWindowDays: Number((await setting("repeat_window_days", "7"))), overdueHours: Number((await setting("overdue_threshold_hours", "24"))) }));
  route("PUT", "/api/settings", { cap: "*" }, async ({ body }) => {
    if (body.followupApprovalRequired != null) (await run("INSERT INTO settings (`key`,value) VALUES ('followup_approval_required',?) ON DUPLICATE KEY UPDATE value=VALUES(value)", String(!!body.followupApprovalRequired)));
    if (body.repeatWindowDays != null) (await run("INSERT INTO settings (`key`,value) VALUES ('repeat_window_days',?) ON DUPLICATE KEY UPDATE value=VALUES(value)", String(Math.min(365, Math.max(1, Math.trunc(Number(body.repeatWindowDays) || 7))))));
    if (body.overdueHours != null) (await run("INSERT INTO settings (`key`,value) VALUES ('overdue_threshold_hours',?) ON DUPLICATE KEY UPDATE value=VALUES(value)", String(Math.min(720, Math.max(1, Math.trunc(Number(body.overdueHours) || 24))))));
    return { ok: true };
  });

  /* التاريخ المحلي (افتراضيًا توقيت القاهرة) بدل UTC حتى لا تنقلب إحصائيات اليوم بعد منتصف الليل */
  const APP_TZ = process.env.APP_TIMEZONE || "Africa/Cairo";
  const localToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: APP_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const localDayStartUtc = () => {
    const day = localToday(), guess = new Date(`${day}T00:00:00Z`);
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: APP_TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(guess);
    const g = k => Number(parts.find(p => p.type === k).value);
    const offsetMin = (Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute")) - guess.getTime()) / 60000;
    return new Date(guess.getTime() - offsetMin * 60000).toISOString().slice(0, 19).replace("T", " ");
  };

  /* لوحة الإحصائيات */
  route("GET", "/api/dashboard", { cap: "dashboard" }, async () => {
    const c = async s => (await one("SELECT COUNT(*) n FROM orders WHERE status=?", s)).n;
    const today = localToday(), dayStart = localDayStartUtc();
    return {
      counts: { total: (await one("SELECT COUNT(*) n FROM orders")).n, new: await c("new"), assigned: await c("assigned"), needsParts: await c("needs_parts"), pendingFollowup: await c("pending_followup"), completed: await c("completed"), cancelled: await c("cancelled") },
      completedToday: (await one("SELECT COUNT(*) n FROM orders WHERE status='completed' AND updated_at>=?", localDayStartUtc())).n,
      unopened: (await one("SELECT COUNT(*) n FROM orders WHERE status='assigned' AND opened_at IS NULL")).n,
      todayScheduled: (await one("SELECT COUNT(*) n FROM orders WHERE scheduled_for=? AND status NOT IN ('completed','cancelled')", today)).n,
      overdue: (await one("SELECT COUNT(*) n FROM orders WHERE status IN ('new','assigned') AND created_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? HOUR)", Math.min(720, Math.max(1, Number((await setting("overdue_threshold_hours", "24"))))))).n,
      pendingAdvances: (await one("SELECT COUNT(*) n FROM advances WHERE status='pending'")).n, pendingLeaves: (await one("SELECT COUNT(*) n FROM leave_requests WHERE status='pending'")).n, pendingExpenses: (await one("SELECT COUNT(*) n FROM tech_expenses WHERE status='pending'")).n,
      pending: { leaves: (await one("SELECT COUNT(*) n FROM leave_requests WHERE status='pending'")).n, advances: (await one("SELECT COUNT(*) n FROM advances WHERE status='pending'")).n, expenses: (await one("SELECT COUNT(*) n FROM tech_expenses WHERE status='pending'")).n },
      warehouse: { openRequests: (await one("SELECT COUNT(*) n FROM wh_requests WHERE status IN ('requested','partially_issued')")).n, lowStock: (await one("SELECT COUNT(*) n FROM wh_items WHERE active=1 AND quantity<=min_quantity")).n },
      openComplaints: (await one("SELECT COUNT(*) n FROM complaints WHERE status IN ('open','in_progress')")).n,
      pendingAdvances: (await one("SELECT COUNT(*) n FROM advances WHERE status='pending'")).n,
      unassigned: (await one("SELECT COUNT(*) n FROM orders WHERE assigned_to IS NULL AND status='new'")).n,
      last14: (await q("SELECT date(submitted_at) d, COUNT(*) n FROM visits WHERE status IN ('completed','pending_followup') AND submitted_at >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 14 DAY) GROUP BY d ORDER BY d")),
      technicians: (await q("SELECT a.id, a.display_name name, (SELECT COUNT(*) FROM orders o WHERE o.assigned_to=a.id AND o.status IN ('assigned','opened','in_progress','needs_parts','parts_available')) open, (SELECT COUNT(*) FROM visits v WHERE v.technician_id=a.id AND v.status IN ('completed','pending_followup') AND v.submitted_at>=DATE_FORMAT(CURRENT_TIMESTAMP, '%Y-%m-01')) doneMonth, (SELECT COUNT(*) FROM visits v WHERE v.technician_id=a.id AND v.status IN ('completed','pending_followup') AND v.submitted_at>=?) doneToday FROM accounts a WHERE a.role='technician' AND a.disabled=0 ORDER BY open DESC,a.display_name", dayStart)),
    };
  });

  /* CORS: يسمح لتطبيقات الأندرويد/الويندوز (أصول محلية) وأي أصول مضافة في CORS_ORIGINS بالاتصال بنفس الخادم عبر Bearer token */
  const corsOrigins = new Set(["capacitor://localhost", "https://localhost", "http://localhost", "app://golden", ...String(process.env.CORS_ORIGINS || "").split(",").map(x => x.trim()).filter(Boolean)]);
  function cors(req, res) {
    const origin = req.headers.origin;
    if (!origin || !corsOrigins.has(origin)) return false;
    res.setHeader("Access-Control-Allow-Origin", origin); res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Requested-With, Authorization"); res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, PUT, DELETE, OPTIONS"); res.setHeader("Access-Control-Max-Age", "86400");
    if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return true; }
    return false;
  }
  const hub = createHub();
  const ctx = { hub, tokenFrom, sessionFrom, db, q, one, run, tx: fn => tx(db, fn), route, event, setting, loadPricing, publicUser, orderOut, ORDER_SELECT, possibleDuplicates, validateOrder, nextOrderNumber, putObject, getObject };
  registerWarehouse(ctx); registerFinance(ctx); registerMisc(ctx); registerChat(ctx); const plus = registerPlus(ctx); registerBatch1(ctx); registerBatch2(ctx); registerBatch3(ctx); registerBatch4(ctx); const b5 = registerBatch5(ctx);

  /* ───────── معالج الطلبات ───────── */
  async function readBody(req, limit) {
    if (req.method === "GET" || req.method === "HEAD" || req.method === "DELETE") return {};
    const chunks = []; let size = 0;
    for await (const ch of req) { size += ch.length; if (size > limit) throw new HttpError(413, "حجم الطلب كبير جدًا"); chunks.push(ch); }
    if (!size) return {};
    try { const b = JSON.parse(Buffer.concat(chunks).toString("utf8")); return b && typeof b === "object" ? b : {}; } catch { throw bad("بيانات غير صالحة"); }
  }
  const sendJson = (res, status, data) => { const b = JSON.stringify(data); res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(b), "Cache-Control": "no-store" }); res.end(b); };

  function serveStatic(req, res, pathname) {
    let p; try { p = normalize(decodeURIComponent(pathname)); } catch { return sendJson(res, 400, { message: "مسار غير صالح" }); }
     if (p === sep || p === "/" ) p = "/index.html";
    let full = resolve(publicDir, "." + p);
    if (!full.startsWith(resolve(publicDir) + sep)) return sendJson(res, 404, { message: "غير موجود" });
    if (!existsSync(full) || statSync(full).isDirectory()) { if (extname(p)) return sendJson(res, 404, { message: "غير موجود" }); full = join(publicDir, "index.html"); }
    const ext = extname(full);
    res.writeHead(200, { "Content-Type": STATIC_TYPES[ext] || "application/octet-stream", "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=300" });
    createReadStream(full).pipe(res);
  }

  const handlerFn = async function handler(req, res) {
    try {
      securityHeaders(res, { secure: secureFor(req) });
      if (cors(req, res)) return;
      const url = new URL(req.url, "http://x"); const ip = (trustProxy ? String(req.headers["x-forwarded-for"] || "").split(",").pop().trim() : "") || req.socket.remoteAddress || "?";
      if (!url.pathname.startsWith("/api/")) return serveStatic(req, res, url.pathname);
      const wait = apiLimiter(ip); if (wait) { res.setHeader("Retry-After", wait); throw new HttpError(429, "طلبات كثيرة، حاول بعد قليل"); }
      const r = routes.find(r => r.method === req.method && r.re.test(url.pathname));
      if (!r) throw notFound("المسار غير موجود");
      // حماية CSRF: كل طلب يغيّر بيانات لازم يحمل هذه الترويسة (المتصفح لا يرسلها عبر مواقع أخرى)
      if (req.method !== "GET" && req.headers["x-requested-with"] !== "golden") throw forbidden("طلب غير مصرح به");
      const session = await sessionFrom(req);
      if (!r.opts.public) {
        if (!session) throw new HttpError(401, "سجّل الدخول أولاً");
        if (session.must_change_password && !url.pathname.endsWith("/change-password") && !url.pathname.endsWith("/me") && !url.pathname.endsWith("/logout")) throw forbidden("غيّر كلمة المرور المؤقتة أولاً");
        if (r.opts.cap && !can(session, r.opts.cap)) throw forbidden();
      }
      const params = r.re.exec(url.pathname).groups || {};
      const body = await readBody(req, r.opts.maxBody || 1_000_000);
      const out = await r.fn({ req, res, ip, params, body, query: Object.fromEntries(url.searchParams), session, user: session && { id: session.id, role: session.role, displayName: session.display_name, perms: session.perms } });
      if (req.method !== "GET" && session) autoAudit(req.method, url.pathname, params, body, session);
      if (out === res) return;
      sendJson(res, 200, out);
    } catch (e) {
      if (res.headersSent) { console.error("[error after headers]", req.method, req.url, e); return res.destroy(); }
      if (e instanceof HttpError) return sendJson(res, e.status, { message: e.message });
      console.error("[error]", req.method, req.url, e); sendJson(res, 500, { message: "حدث خطأ غير متوقع" });
    }
  };
  handlerFn.startJobs = () => { plus.startJobs(); b5.startJobs(); };
  return handlerFn;
}
