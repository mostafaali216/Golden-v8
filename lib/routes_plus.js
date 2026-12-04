import { createSign } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { bad, notFound, intId, num, str, need, can, forbidden, DEFAULT_APPLIANCES } from "./util.js";
import { buildXlsx, colName } from "./xlsx.js";

const ts = v => v instanceof Date ? v.getTime() : v ? new Date(String(v).replace(" ", "T") + (String(v).includes("Z") ? "" : "Z")).getTime() : NaN;
const hrs = (a, b) => { const x = ts(a), y = ts(b); return Number.isFinite(x) && Number.isFinite(y) && y >= x ? (y - x) / 3.6e6 : null; };
const avg = a => { const v = a.filter(x => x != null); return v.length ? Math.round(v.reduce((s, x) => s + x, 0) / v.length * 10) / 10 : null; };

/** بحث شامل، لوحة SLA، سجل النشاط، تسجيل أجهزة الإشعارات، تذكيرات تلقائية، موقع الفني، نسخة التطبيق */
export function registerPlus({ q, one, run, route, setting }) {
  /* ───── بحث شامل ───── */
  route("GET", "/api/search", {}, async ({ query, user }) => {
    const term = String(query.q || "").trim().slice(0, 60);
    if (term.length < 2) return { orders: [], devices: [], people: [] };
    const s = `%${term}%`, tech = user.role === "technician";
    if (!tech && !can(user, "orders.read")) throw forbidden();
    const own = tech ? " AND o.assigned_to=?" : "", ownP = tech ? [user.id] : [];
    const orders = await q(`SELECT o.id, o.order_number, o.customer_name, o.phone1, o.brand, o.product_type, o.serial_number, o.status, o.global_visit_number FROM orders o WHERE (o.customer_name LIKE ? OR o.phone1 LIKE ? OR o.phone2 LIKE ? OR o.serial_number LIKE ? OR o.global_visit_number LIKE ? OR o.address LIKE ? OR CAST(o.order_number AS CHAR)=? OR CAST(o.id AS CHAR)=?)${own} ORDER BY o.id DESC LIMIT 12`, s, s, s, s, s, s, term, term, ...ownP);
    let people = [];
    if (!tech) people = await q("SELECT id, display_name name, role FROM accounts WHERE disabled=0 AND (display_name LIKE ? OR username LIKE ?) ORDER BY display_name LIMIT 6", s, s);
    return { orders, people };
  });

  /* ───── لوحة SLA وأداء الفنيين ───── */
  route("GET", "/api/sla", { cap: "reports" }, async ({ query }) => {
    const days = Math.min(365, Math.max(1, num(query.days, 30)));
    const rows = await q("SELECT o.id, o.status, o.brand, o.assigned_to, o.assigned_at, o.opened_at, o.created_at, o.updated_at, a.display_name tname, (SELECT MIN(v.submitted_at) FROM visits v WHERE v.order_id=o.id) first_visit FROM orders o LEFT JOIN accounts a ON a.id=o.assigned_to WHERE o.created_at >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? DAY)", days);
    const done = r => ["completed", "pending_followup"].includes(r.status);
    const byTech = new Map(), byBrand = new Map();
    for (const r of rows) {
      const t = byTech.get(r.assigned_to) || { id: r.assigned_to, name: r.tname || "غير موزع", total: 0, completed: 0, toOpen: [], toClose: [] };
      t.total++; if (done(r)) t.completed++;
      t.toOpen.push(hrs(r.assigned_at || r.created_at, r.opened_at)); if (done(r)) t.toClose.push(hrs(r.opened_at || r.created_at, r.first_visit || r.updated_at));
      byTech.set(r.assigned_to, t);
      const b = byBrand.get(r.brand || "—") || { brand: r.brand || "—", total: 0, completed: 0, toClose: [] };
      b.total++; if (done(r)) { b.completed++; b.toClose.push(hrs(r.created_at, r.first_visit || r.updated_at)); } byBrand.set(r.brand || "—", b);
    }
    const technicians = [...byTech.values()].filter(t => t.id).map(t => ({ id: t.id, name: t.name, total: t.total, completed: t.completed, rate: t.total ? Math.round(t.completed / t.total * 100) : 0, avgOpenHours: avg(t.toOpen), avgCloseHours: avg(t.toClose) })).sort((a, b) => b.completed - a.completed);
    const brands = [...byBrand.values()].map(b => ({ brand: b.brand, total: b.total, completed: b.completed, avgCloseHours: avg(b.toClose) })).sort((a, b) => b.total - a.total).slice(0, 12);
    const all = rows.filter(r => r.assigned_to);
    return { days, total: rows.length, completed: rows.filter(done).length, avgOpenHours: avg(all.map(r => hrs(r.assigned_at || r.created_at, r.opened_at))), avgCloseHours: avg(rows.filter(done).map(r => hrs(r.created_at, r.first_visit || r.updated_at))), technicians, brands };
  });

  /* ───── سجل النشاط (أحداث البلاغات + الماليات) ───── */
  route("GET", "/api/activity", { cap: "*" }, async ({ query }) => {
    const limit = Math.min(200, Math.max(10, Math.floor(num(query.limit, 80)))), safe = async sql => { try { return await q(sql); } catch (e) { console.error("activity query failed:", e.message); return []; } };
    const iso = v => v instanceof Date ? v.toISOString() : v == null ? null : String(v);
    const ev = await safe(`SELECT e.id, e.type, e.details, e.created_at, e.order_id, o.order_number, a.display_name actor FROM events e LEFT JOIN accounts a ON a.id=e.actor_id LEFT JOIN orders o ON o.id=e.order_id ORDER BY e.id DESC LIMIT ${limit}`);
    const au = await safe(`SELECT au.id, au.action type, au.details, au.created_at, a.display_name actor FROM audit au LEFT JOIN accounts a ON a.id=au.actor_id ORDER BY au.id DESC LIMIT ${limit}`);
    const items = [...ev.map(x => ({ kind: "order", id: x.id, type: x.type, details: x.details, order_number: x.order_number, actor: x.actor, created_at: iso(x.created_at) })), ...au.map(x => ({ kind: "finance", id: x.id, type: x.type, details: x.details, actor: x.actor, created_at: iso(x.created_at) }))].sort((a, b) => (ts(b.created_at) || 0) - (ts(a.created_at) || 0)).slice(0, limit);
    return { items };
  });

  /* ───── أجهزة الإشعارات (FCM) ───── */
  route("POST", "/api/push/register", {}, async ({ body, user }) => {
    const token = need(body?.token, "الرمز", 255); const platform = String(body?.platform || "android").slice(0, 20);
    await run("DELETE FROM push_tokens WHERE token=?", token);
    await run("INSERT INTO push_tokens (account_id, token, platform) VALUES (?,?,?)", user.id, token, platform);
    return { ok: true, enabled: Boolean(fcmConfig()) };
  });
  route("DELETE", "/api/push/register", {}, async ({ body, user }) => { if (body?.token) await run("DELETE FROM push_tokens WHERE token=? AND account_id=?", String(body.token), user.id); else await run("DELETE FROM push_tokens WHERE account_id=?", user.id); return { ok: true }; });

  /* ───── موقع الفني عند فتح البلاغ ───── */
  route("POST", "/api/orders/:id/location", {}, async ({ params, body, user }) => {
    const id = intId(params.id), lat = Number(body?.lat), lng = Number(body?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw bad("إحداثيات غير صحيحة");
    const o = await one("SELECT assigned_to FROM orders WHERE id=?", id); if (!o) throw notFound("البلاغ غير موجود");
    if (user.role !== "technician" || o.assigned_to !== user.id) throw forbidden();
    await run("UPDATE orders SET open_lat=?, open_lng=? WHERE id=?", lat, lng, id);
    return { ok: true };
  });
  route("GET", "/api/map/opened", { cap: "orders.read" }, async () => ({
    items: await q("SELECT o.id, o.order_number, o.customer_name, o.address, o.status, o.open_lat lat, o.open_lng lng, o.opened_at, a.display_name technician FROM orders o LEFT JOIN accounts a ON a.id=o.assigned_to WHERE o.open_lat IS NOT NULL AND o.opened_at >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 2 DAY) ORDER BY o.opened_at DESC LIMIT 100"),
  }));

  /* ───── أنواع الأجهزة المنزلية (قابلة للإضافة) + لون الماركة ───── */
  const readAppliances = async () => { try { const v = JSON.parse(await setting("appliance_types", "")); if (Array.isArray(v) && v.length) return v; } catch {} return DEFAULT_APPLIANCES; };
  route("GET", "/api/appliance-types", {}, async () => ({ items: await readAppliances() }));
  route("PUT", "/api/appliance-types", { cap: "*" }, async ({ body }) => {
    const items = [...new Set((Array.isArray(body?.items) ? body.items : []).map(x => String(x).trim().slice(0, 60)).filter(Boolean))].slice(0, 80);
    if (!items.length) throw bad("أضف نوعًا واحدًا على الأقل");
    await run("INSERT INTO settings (`key`,value) VALUES ('appliance_types',?) ON DUPLICATE KEY UPDATE value=VALUES(value)", JSON.stringify(items)); return { items };
  });
  route("PUT", "/api/catalog/brands/:id/color", { cap: "*" }, async ({ params, body }) => {
    const c = body?.color == null || body.color === "" ? null : String(body.color); if (c && !/^#[0-9a-fA-F]{6}$/.test(c)) throw bad("لون غير صحيح");
    await run("UPDATE brands SET color=? WHERE id=?", c, intId(params.id)); return { ok: true };
  });

  /* ───── أعطال كل جهاز (قائمة اختيارات مشتركة بين العطل المبدئي والفعلي) ───── */
  route("GET", "/api/faults", {}, async () => ({ items: (await q("SELECT id, device_key deviceKey, name FROM faults ORDER BY device_key, name")) }));
  route("POST", "/api/faults", { cap: "*" }, async ({ body }) => {
    const key = need(body?.deviceKey, "الجهاز", 120), names = [...new Set((Array.isArray(body?.names) ? body.names : [body?.name]).map(x => String(x ?? "").trim().slice(0, 200)).filter(Boolean))].slice(0, 300);
    if (!names.length) throw bad("اكتب اسم العطل");
    let added = 0; for (const n of names) if (!(await one("SELECT 1 x FROM faults WHERE device_key=? AND name=?", key, n))) { await run("INSERT INTO faults (device_key,name) VALUES (?,?)", key, n); added++; }
    return { ok: true, added };
  });
  route("DELETE", "/api/faults/:id", { cap: "*" }, async ({ params }) => { await run("DELETE FROM faults WHERE id=?", intId(params.id)); return { ok: true }; });

  /* ───── قالب Excel ديناميكي بقوائم منسدلة مترابطة (ماركة→موديل، جهاز→عطل) ───── */
  route("GET", "/api/templates/orders.xlsx", { cap: "orders.write" }, async ({ res }) => {
    const brands = await q("SELECT id, name FROM brands ORDER BY name"), models = await q("SELECT brand_id, name FROM models ORDER BY name"), faults = await q("SELECT device_key, name FROM faults ORDER BY name");
    const appliances = await readAppliances(), products = ["أجهزة منزلية", "تكييف"];
    const keys = [...new Set([...appliances, ...products.filter(p => p !== "أجهزة منزلية"), ...faults.map(f => f.device_key)])];
    // ورقة القوائم الثابتة: A منتجات، B أجهزة منزلية، C ماركات، D نوع الزيارة
    const maxS = Math.max(products.length, appliances.length, brands.length, 2);
    const stat = [["نوع المنتج", "نوع الجهاز المنزلي", "الماركة", "نوع الزيارة"]]; for (let i = 0; i < maxS; i++) stat.push([products[i] || "", appliances[i] || "", brands[i]?.name || "", ["صيانة", "تركيب"][i] || ""]);
    // ورقة الموديلات: رأس كل عمود = ماركة
    const mBy = brands.map(b => models.filter(m => m.brand_id === b.id).map(m => m.name)), mMax = Math.max(1, ...mBy.map(a => a.length));
    const mRows = [brands.map(b => b.name)]; for (let i = 0; i < mMax; i++) mRows.push(mBy.map(a => a[i] || ""));
    // ورقة الأعطال: رأس كل عمود = جهاز
    const fBy = keys.map(k => faults.filter(f => f.device_key === k).map(f => f.name)), fMax = Math.max(1, ...fBy.map(a => a.length));
    const fRows = [keys]; for (let i = 0; i < fMax; i++) fRows.push(fBy.map(a => a[i] || ""));
    const heads = ["اسم العميل", "الهاتف", "هاتف آخر", "العنوان", "رابط الموقع", "نوع المنتج", "نوع الجهاز المنزلي", "وصف العطل", "نوع الزيارة", "الماركة", "الموديل", "السيريال", "رقم مسلسل الشركة الأم", "الموعد", "ملاحظات"];
    const N = 1000, lastModelCol = colName(Math.max(0, brands.length - 1)), lastFaultCol = colName(Math.max(0, keys.length - 1));
    // الجهاز المرجعي للعطل: لو المنتج "أجهزة منزلية" نأخذ نوع الجهاز، وإلا نأخذ المنتج نفسه
    const dev = r => `IF($F${r}="أجهزة منزلية",$G${r},$F${r})`;
    const dependent = (hdrRange, base, keyExpr, rows) => `OFFSET(${base},1,MATCH(${keyExpr},${hdrRange},0)-1,MAX(1,COUNTA(OFFSET(${base},1,MATCH(${keyExpr},${hdrRange},0)-1,${rows},1))),1)`;
    const vals = [
      { sqref: `F2:F${N}`, formula: `'القوائم'!$A$2:$A$${1 + products.length}`, title: "نوع المنتج" },
      { sqref: `G2:G${N}`, formula: `'القوائم'!$B$2:$B$${1 + appliances.length}`, title: "نوع الجهاز المنزلي" },
      { sqref: `I2:I${N}`, formula: `'القوائم'!$D$2:$D$3`, title: "نوع الزيارة" },
      ...(brands.length ? [{ sqref: `J2:J${N}`, formula: `'القوائم'!$C$2:$C$${1 + brands.length}`, title: "الماركة", error: "اختر الماركة من القائمة" },
        { sqref: `K2:K${N}`, formula: dependent(`'الموديلات'!$A$1:$${lastModelCol}$1`, "'الموديلات'!$A$1", "$J2", mMax), title: "الموديل", error: "اختر موديلًا يخص الماركة المختارة" }] : []),
      { sqref: `H2:H${N}`, formula: dependent(`'الأعطال'!$A$1:$${lastFaultCol}$1`, "'الأعطال'!$A$1", dev(2), fMax), title: "وصف العطل", error: "اختر عطلًا من قائمة هذا الجهاز" },
    ];
    const buf = buildXlsx([
      { name: "البلاغات", rows: [heads], widths: [22, 15, 15, 30, 24, 16, 20, 26, 14, 16, 20, 20, 22, 14, 28], header: true, freeze: true, rtl: true, validations: vals, textCols: [1, 2, 11, 12] },
      { name: "القوائم", rows: stat, hidden: true }, { name: "الموديلات", rows: mRows, hidden: true }, { name: "الأعطال", rows: fRows, hidden: true },
    ]);
    res.writeHead(200, { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Length": buf.length, "Content-Disposition": 'attachment; filename="golden-orders-template.xlsx"', "Cache-Control": "no-store" }); res.end(buf); return res;
  });

  /* ───── نسخة التطبيقات (تنبيه تحديث) ───── */
  route("GET", "/api/app-version", { public: true }, async () => ({
    android: process.env.APP_LATEST_ANDROID || null, desktop: process.env.APP_LATEST_DESKTOP || null, url: process.env.APP_DOWNLOAD_URL || null,
  }));

  /* ───── تذكيرات تلقائية ───── */
  async function notify(accountId, type, title, message) { await run("INSERT INTO notifications (recipient_id,type,title,message) VALUES (?,?,?,?)", accountId, type, title, String(message).slice(0, 250)); }
  async function once(orderId, kind) { const r = await run("INSERT INTO reminders_sent (order_id, kind) VALUES (?,?)", orderId, kind).catch(() => null); return Boolean(r); }
  async function remindersTick() {
    const unopenedH = Math.max(1, Number(await setting("reminder_unopened_hours", "3")) || 3);
    const overdueH = Math.max(1, Number(await setting("overdue_threshold_hours", "24")) || 24);
    const admins = await q("SELECT id FROM accounts WHERE disabled=0 AND role='admin'");
    const un = await q("SELECT id, order_number, customer_name, assigned_to FROM orders WHERE status='assigned' AND opened_at IS NULL AND assigned_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? HOUR) AND assigned_at >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 7 DAY) LIMIT 50", unopenedH);
    for (const o of un) if (await once(o.id, "unopened")) {
      await notify(o.assigned_to, "reminder_unopened", "تذكير: بلاغ لم تفتحه", `بلاغ #${o.order_number ?? o.id} · ${o.customer_name}`);
      for (const a of admins) await notify(a.id, "reminder_unopened", "فني لم يفتح بلاغًا", `بلاغ #${o.order_number ?? o.id} · ${o.customer_name} لم يُفتح منذ ${unopenedH} ساعات`);
    }
    const od = await q("SELECT id, order_number, customer_name FROM orders WHERE status IN ('new','assigned') AND created_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? HOUR) AND created_at >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 14 DAY) LIMIT 50", overdueH);
    for (const o of od) if (await once(o.id, "overdue")) for (const a of admins) await notify(a.id, "reminder_overdue", "بلاغ متأخر", `بلاغ #${o.order_number ?? o.id} · ${o.customer_name} تجاوز ${overdueH} ساعة`);
  }

  /* ───── إرسال إشعارات FCM (HTTP v1) ───── */
  let sa; function fcmConfig() {
    if (sa !== undefined) return sa;
    try { const raw = process.env.FCM_SERVICE_ACCOUNT || ""; sa = raw ? JSON.parse(raw.trim().startsWith("{") ? raw : readFileSync(raw, "utf8")) : (process.env.FCM_SERVICE_ACCOUNT_FILE && existsSync(process.env.FCM_SERVICE_ACCOUNT_FILE) ? JSON.parse(readFileSync(process.env.FCM_SERVICE_ACCOUNT_FILE, "utf8")) : null); } catch { sa = null; }
    return sa;
  }
  let tokenCache = { t: null, exp: 0 };
  async function accessToken(cfg) {
    if (tokenCache.t && Date.now() < tokenCache.exp - 60000) return tokenCache.t;
    const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url"), now = Math.floor(Date.now() / 1000);
    const head = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iss: cfg.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 })}`;
    const sig = createSign("RSA-SHA256").update(head).sign(cfg.private_key, "base64url");
    const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${sig}` }) });
    const j = await r.json(); if (!j.access_token) throw new Error("FCM auth failed");
    tokenCache = { t: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 }; return j.access_token;
  }
  async function pushTick() {
    const cfg = fcmConfig(); if (!cfg) return;
    await run("UPDATE notifications SET pushed=1 WHERE pushed=0 AND created_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 10 MINUTE)");
    const list = await q("SELECT id, recipient_id, title, message, type FROM notifications WHERE pushed=0 ORDER BY id LIMIT 50");
    if (!list.length) return;
    const at = await accessToken(cfg);
    for (const n of list) {
      await run("UPDATE notifications SET pushed=1 WHERE id=?", n.id);
      for (const t of await q("SELECT token FROM push_tokens WHERE account_id=?", n.recipient_id)) {
        const r = await fetch(`https://fcm.googleapis.com/v1/projects/${cfg.project_id}/messages:send`, { method: "POST", headers: { Authorization: `Bearer ${at}`, "Content-Type": "application/json" }, body: JSON.stringify({ message: { token: t.token, notification: { title: n.title, body: n.message }, data: { type: String(n.type) }, android: { priority: "HIGH", notification: { channel_id: "golden-default" } } } }) }).catch(() => null);
        if (r && (r.status === 404 || r.status === 400)) await run("DELETE FROM push_tokens WHERE token=?", t.token);
      }
    }
  }

  function startJobs() {
    const safe = f => () => f().catch(e => console.error("job:", e.message));
    const a = setInterval(safe(remindersTick), 5 * 60_000), b = setInterval(safe(pushTick), 10_000);
    a.unref?.(); b.unref?.(); setTimeout(safe(remindersTick), 20_000).unref?.();
    return () => { clearInterval(a); clearInterval(b); };
  }
  return { startJobs, remindersTick, pushTick };
}
