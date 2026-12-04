import { randomBytes } from "node:crypto";
import { bad, notFound, forbidden, intId, num, str, need, money, can } from "./util.js";

const REASONS = { absent: "العميل غير موجود", refused: "العميل رفض الصيانة", part_missing: "قطعة غير متوفرة", address: "عنوان خاطئ/تعذر الوصول", reschedule: "طلب العميل التأجيل", other: "سبب آخر" };
const EXP_CATS = ["مواصلات", "بنزين", "وجبة", "أدوات", "أخرى"];
const IMG = /^data:(image\/(?:png|jpe?g|webp));base64,(.+)$/s;
export const pkey = p => String(p || "").replace(/\D/g, "").slice(-10);
export const dayStr = (d = new Date()) => new Date(d.getTime() + 2 * 3600e3).toISOString().slice(0, 10);   // اليوم بتوقيت القاهرة (تقريبي UTC+2)
const mr = m => { const month = /^\d{4}-\d{2}$/.test(m || "") ? m : dayStr().slice(0, 7); const [y, mo] = month.split("-").map(Number); return { month, from: `${month}-01`, to: mo === 12 ? `${y + 1}-01-01` : `${y}-${String(mo + 1).padStart(2, "0")}-01` }; };
const km = (a, b, c, d) => { const r = x => x * Math.PI / 180, dl = r(c - a), dg = r(d - b), x = Math.sin(dl / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(dg / 2) ** 2; return 6371 * 2 * Math.asin(Math.sqrt(x)); };
export const coordsFromUrl = u => { const s = decodeURIComponent(String(u || "")); const m = s.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || s.match(/[?&](?:q|ll|query|destination)=(-?\d+\.\d+)(?:,|%2C)(-?\d+\.\d+)/) || s.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/); return m ? [Number(m[1]), Number(m[2])] : null; };

/** الدفعة 5: عاجل، سبب عدم الإتمام، صور قبل/بعد، توقيع التسليم، علامات العملاء، مصروفات الفنيين، الحضور والموقع، الأهداف، الإعلانات */
export function registerBatch4({ q, one, run, route, putObject, getObject, setting }) {
  const insId = r => Number(r.insertId ?? r.lastInsertRowid ?? r.id);
  const audit = (user, action, entity, id, details, amount = null) => run("INSERT INTO audit (action,entity,entity_id,amount,details,actor_id) VALUES (?,?,?,?,?,?)", action, entity, id, amount, String(details).slice(0, 250), user.id);
  const notify = (to, type, title, msg) => run("INSERT INTO notifications (recipient_id,type,title,message) VALUES (?,?,?,?)", to, type, title, String(msg).slice(0, 250));
  const managers = () => q("SELECT id FROM accounts WHERE disabled=0 AND role IN ('admin','supervisor')");
  const orderFor = async (id, user, { write = false } = {}) => {
    const o = await one("SELECT * FROM orders WHERE id=?", id); if (!o) throw notFound("البلاغ غير موجود");
    if (user.role === "technician" ? o.assigned_to !== user.id : !can(user, write ? "orders.write" : "orders.read")) throw forbidden();
    return o;
  };
  const savePhoto = async (data, prefix) => { const m = String(data || "").match(IMG); if (!m) throw bad("الملف يجب أن يكون صورة"); const buf = Buffer.from(m[2], "base64"); if (buf.length < 100 || buf.length > 9e6) throw bad("حجم الصورة غير مقبول (حتى 9MB)"); const key = `${prefix}/${randomBytes(24).toString("hex")}`; await putObject(key, buf, m[1]); return { key, mime: m[1] }; };

  /* ───── طلب عاجل ───── */
  route("POST", "/api/orders/:id/urgent", { cap: "orders.write" }, async ({ params, body, user }) => {
    const o = await orderFor(intId(params.id), user, { write: true }), on = body.urgent ? 1 : 0;
    await run("UPDATE orders SET is_urgent=? WHERE id=?", on, o.id); await audit(user, on ? "order_urgent" : "order_normal", "order", o.id, `#${o.order_number}`);
    if (on && o.assigned_to) await notify(o.assigned_to, "urgent", "🔴 طلب عاجل", `البلاغ #${o.order_number} (${o.customer_name}) عاجل — ابدأ به أولًا`);
    return { ok: true, urgent: !!on };
  });

  /* ───── عدم إتمام الزيارة بسبب محدد + إعادة جدولة ───── */
  route("GET", "/api/incident-reasons", {}, async () => REASONS);
  route("POST", "/api/orders/:id/incident", { }, async ({ params, body, user }) => {
    const o = await orderFor(intId(params.id), user, { write: true }), reason = String(body.reason);
    if (!REASONS[reason]) throw bad("اختر سببًا صالحًا");
    const re = body.rescheduledFor ? String(body.rescheduledFor).slice(0, 10) : null; if (re && (!/^\d{4}-\d{2}-\d{2}$/.test(re) || isNaN(Date.parse(re)))) throw bad("تاريخ غير صالح");
    if (reason === "reschedule" && !re) throw bad("حدد موعدًا جديدًا");
    await run("INSERT INTO order_incidents (order_id,technician_id,reason,note,rescheduled_for,created_by) VALUES (?,?,?,?,?,?)", o.id, o.assigned_to, reason, str(body.note, 500), re, user.id);
    if (re) await run("UPDATE orders SET scheduled_for=?, schedule_note=?, status=CASE WHEN status IN ('opened','in_progress') THEN 'assigned' ELSE status END, updated_at=CURRENT_TIMESTAMP WHERE id=?", re, REASONS[reason].slice(0, 200), o.id);
    for (const m of await managers()) if (m.id !== user.id) await notify(m.id, "incident", "تعذر إتمام زيارة", `#${o.order_number} ${o.customer_name}: ${REASONS[reason]}${re ? ` — موعد جديد ${re}` : ""}`);
    await audit(user, "order_incident", "order", o.id, `${REASONS[reason]}${re ? " → " + re : ""}`); return { ok: true };
  });
  route("GET", "/api/orders/:id/incidents", {}, async ({ params, user }) => {
    const o = await orderFor(intId(params.id), user);
    return (await q("SELECT i.*, a.display_name actor FROM order_incidents i LEFT JOIN accounts a ON a.id=i.created_by WHERE i.order_id=? ORDER BY i.id DESC", o.id)).map(r => ({ id: r.id, reason: r.reason, label: REASONS[r.reason] || r.reason, note: r.note, rescheduledFor: r.rescheduled_for ? String(r.rescheduled_for).slice(0, 10) : null, actor: r.actor, at: r.created_at }));
  });

  /* ───── صور قبل / بعد ───── */
  route("POST", "/api/orders/:id/photos", { maxBody: 14e6 }, async ({ params, body, user }) => {
    const o = await orderFor(intId(params.id), user, { write: true }), kind = body.kind === "after" ? "after" : "before";
    if ((await one("SELECT COUNT(*) n FROM order_photos WHERE order_id=? AND kind=?", o.id, kind)).n >= 8) throw bad("حد أقصى 8 صور لكل نوع");
    const p = await savePhoto(body.dataBase64, "photos"); const r = await run("INSERT INTO order_photos (order_id,kind,mime,path,created_by) VALUES (?,?,?,?,?)", o.id, kind, p.mime, p.key, user.id); return { id: insId(r) };
  });
  route("GET", "/api/orders/:id/photos", {}, async ({ params, user }) => {
    const o = await orderFor(intId(params.id), user);
    return (await q("SELECT id,kind,created_at FROM order_photos WHERE order_id=? ORDER BY id", o.id)).map(r => ({ id: r.id, kind: r.kind, at: r.created_at, url: `/api/order-photos/${r.id}` }));
  });
  route("GET", "/api/order-photos/:id", {}, async ({ params, user, res }) => {
    const p = await one("SELECT * FROM order_photos WHERE id=?", intId(params.id)); if (!p) throw notFound(); await orderFor(p.order_id, user);
    const bytes = await getObject(p.path); if (!bytes) throw notFound();
    res.writeHead(200, { "Content-Type": p.mime, "Content-Length": bytes.byteLength, "Cache-Control": "private, max-age=600" }); res.end(bytes); return res;
  });
  route("DELETE", "/api/order-photos/:id", {}, async ({ params, user }) => {
    const p = await one("SELECT * FROM order_photos WHERE id=?", intId(params.id)); if (!p) throw notFound();
    if (p.created_by !== user.id && !can(user, "orders.write")) throw forbidden(); await run("DELETE FROM order_photos WHERE id=?", p.id); return { ok: true };
  });

  /* ───── توقيع العميل عند التسليم ───── */
  route("POST", "/api/orders/:id/handover", { maxBody: 3e6 }, async ({ params, body, user }) => {
    const o = await orderFor(intId(params.id), user, { write: true }), sig = String(body.signature || "");
    if (!/^data:image\/png;base64,[A-Za-z0-9+/=]{200,}$/.test(sig) || sig.length > 2.5e6) throw bad("التوقيع غير صالح");
    await run("DELETE FROM order_handovers WHERE order_id=?", o.id);
    await run("INSERT INTO order_handovers (order_id,name,signature,created_by) VALUES (?,?,?,?)", o.id, str(body.name, 200) || o.customer_name, sig, user.id);
    await audit(user, "handover_signed", "order", o.id, `#${o.order_number}`); return { ok: true };
  });
  route("GET", "/api/orders/:id/handover", {}, async ({ params, user }) => {
    const o = await orderFor(intId(params.id), user), h = await one("SELECT * FROM order_handovers WHERE order_id=?", o.id);
    return h ? { signed: true, name: h.name, at: h.created_at, signature: h.signature } : { signed: false };
  });

  /* ───── عملاء VIP / قائمة سوداء ───── */
  route("GET", "/api/customers/flag", { cap: "orders.read" }, async ({ query }) => { const k = pkey(query.phone); if (k.length < 8) return { flag: null }; const f = await one("SELECT flag,note FROM customer_flags WHERE phone_key=?", k); return f ? { flag: f.flag, note: f.note } : { flag: null }; });
  route("GET", "/api/customers/flags", { cap: "orders.read" }, async () => Object.fromEntries((await q("SELECT phone_key,flag,note FROM customer_flags")).map(r => [r.phone_key, { flag: r.flag, note: r.note }])));
  route("PUT", "/api/customers/flag", { cap: "orders.write" }, async ({ body, user }) => {
    const k = pkey(body.phone); if (k.length < 8) throw bad("رقم هاتف غير صالح"); const flag = String(body.flag || "");
    if (!flag) { await run("DELETE FROM customer_flags WHERE phone_key=?", k); await audit(user, "flag_removed", "customer", 0, k); return { ok: true }; }
    if (!["vip", "blocked"].includes(flag)) throw bad("علامة غير صالحة");
    if (flag === "blocked" && !str(body.note)) throw bad("اكتب سبب الحظر");
    const ex = await one("SELECT 1 x FROM customer_flags WHERE phone_key=?", k);
    if (ex) await run("UPDATE customer_flags SET flag=?,note=?,name=?,phone=?,created_by=?,updated_at=CURRENT_TIMESTAMP WHERE phone_key=?", flag, str(body.note, 500), str(body.name, 200), str(body.phone, 40), user.id, k);
    else await run("INSERT INTO customer_flags (phone_key,phone,name,flag,note,created_by) VALUES (?,?,?,?,?,?)", k, str(body.phone, 40), str(body.name, 200), flag, str(body.note, 500), user.id);
    await audit(user, "flag_set", "customer", 0, `${k} ${flag}`); return { ok: true };
  });

  /* ───── مصروفات الفنيين (بإيصال) ───── */
  route("GET", "/api/expense-categories", {}, async () => EXP_CATS);
  route("POST", "/api/me/expenses", { cap: "tech.self", maxBody: 14e6 }, async ({ body, user }) => {
    const amount = money(body.amount); if (!(amount > 0) || amount > 100000) throw bad("المبلغ غير صالح");
    const cat = EXP_CATS.includes(body.category) ? body.category : "أخرى"; let rec = null;
    if (body.receiptBase64) rec = await savePhoto(body.receiptBase64, "receipts");
    const oid = body.orderId ? intId(body.orderId) : null;
    const r = await run("INSERT INTO tech_expenses (technician_id,order_id,title,category,amount,receipt_path,receipt_mime) VALUES (?,?,?,?,?,?,?)", user.id, oid, need(body.title, "البيان", 200), cat, amount, rec?.key ?? null, rec?.mime ?? null);
    for (const a of await q("SELECT id FROM accounts WHERE disabled=0 AND (role='admin' OR role='accountant')")) await notify(a.id, "expense", "مصروف فني جديد", `${user.displayName}: ${body.title} — ${amount}`);
    return { id: insId(r) };
  });
  const expOut = r => ({ id: r.id, technicianId: r.technician_id, technician: r.tech, orderId: r.order_id, title: r.title, category: r.category, amount: Number(r.amount), status: r.status, note: r.decision_note, hasReceipt: !!r.receipt_path, at: r.created_at, decidedAt: r.decided_at });
  route("GET", "/api/me/expenses", { cap: "tech.self" }, async ({ user }) => (await q("SELECT e.*, a.display_name tech FROM tech_expenses e JOIN accounts a ON a.id=e.technician_id WHERE e.technician_id=? ORDER BY e.id DESC LIMIT 80", user.id)).map(expOut));
  route("GET", "/api/tech-expenses", { cap: "finance.read" }, async ({ query }) => {
    const st = ["pending", "approved", "rejected"].includes(query.status) ? query.status : null;
    return (await q(`SELECT e.*, a.display_name tech FROM tech_expenses e JOIN accounts a ON a.id=e.technician_id ${st ? "WHERE e.status=?" : ""} ORDER BY e.id DESC LIMIT 200`, ...(st ? [st] : []))).map(expOut);
  });
  route("POST", "/api/tech-expenses/:id/decision", { cap: "finance.write" }, async ({ params, body, user }) => {
    const e = await one("SELECT * FROM tech_expenses WHERE id=?", intId(params.id)); if (!e) throw notFound(); if (e.status !== "pending") throw bad("تم البت في هذا المصروف");
    const ok = !!body.approve; await run("UPDATE tech_expenses SET status=?,decided_by=?,decision_note=?,decided_at=CURRENT_TIMESTAMP WHERE id=?", ok ? "approved" : "rejected", user.id, str(body.note, 300), e.id);
    if (ok) await run("INSERT INTO expenses (title,amount,category,notes,created_by) VALUES (?,?,?,?,?)", `${e.title} (مصروف فني)`, e.amount, "مصروفات فنيين", `فني #${e.technician_id}`, user.id);
    await notify(e.technician_id, "expense", ok ? "تم اعتماد مصروفك" : "تم رفض مصروفك", `${e.title} — ${Number(e.amount)}${body.note ? `: ${body.note}` : ""}`);
    await audit(user, ok ? "tech_expense_ok" : "tech_expense_no", "expense", e.id, e.title, Number(e.amount)); return { ok: true };
  });
  route("GET", "/api/tech-expenses/:id/receipt", {}, async ({ params, user, res }) => {
    const e = await one("SELECT * FROM tech_expenses WHERE id=?", intId(params.id)); if (!e || !e.receipt_path) throw notFound();
    if (e.technician_id !== user.id && !can(user, "finance.read")) throw forbidden();
    const bytes = await getObject(e.receipt_path); if (!bytes) throw notFound(); res.writeHead(200, { "Content-Type": e.receipt_mime, "Content-Length": bytes.byteLength, "Cache-Control": "private, max-age=600" }); res.end(bytes); return res;
  });

  /* ───── الحضور والانصراف + الموقع ───── */
  const putLoc = async (id, lat, lng) => { if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return; if (await one("SELECT 1 x FROM tech_locations WHERE account_id=?", id)) await run("UPDATE tech_locations SET lat=?,lng=?,updated_at=CURRENT_TIMESTAMP WHERE account_id=?", lat, lng, id); else await run("INSERT INTO tech_locations (account_id,lat,lng) VALUES (?,?,?)", id, lat, lng); };
  const zoneOf = async (id, kind) => one("SELECT * FROM attendance_zones WHERE account_id=? AND kind=?", id, kind);
  const zoneOut = z => z ? { label: z.label, lat: z.lat, lng: z.lng, radius: Number(z.radius_m) } : null;
  const inZone = async (id, kind, ok, lat, lng) => { const z = await zoneOf(id, kind); if (!z) return; if (!ok) throw bad(`مطلوب تفعيل الموقع لتسجيل ${kind === "in" ? "الحضور" : "الانصراف"} (يوجد نطاق محدد لك)`); const d = km(z.lat, z.lng, lat, lng) * 1000; if (d > Number(z.radius_m)) throw bad(`أنت خارج نطاق ${kind === "in" ? "الحضور" : "الانصراف"} المسموح (${z.label || "النطاق"}) — تبعد ${Math.round(d)} متر والمسموح ${z.radius_m} متر`); };
  const attOut = r => r && ({ id: r.id, day: String(r.day).slice(0, 10), inAt: r.in_at, outAt: r.out_at, inLat: r.in_lat, inLng: r.in_lng, outLat: r.out_lat, outLng: r.out_lng, minutes: r.out_at ? Math.max(0, Math.round((Date.parse(String(r.out_at).replace(" ", "T") + "Z") - Date.parse(String(r.in_at).replace(" ", "T") + "Z")) / 60000)) : null });
  route("GET", "/api/me/attendance", {}, async ({ user }) => ({ zones: { in: zoneOut(await zoneOf(user.id, "in")), out: zoneOut(await zoneOf(user.id, "out")) }, today: attOut(await one("SELECT * FROM attendance WHERE account_id=? AND day=?", user.id, dayStr())), recent: (await q("SELECT * FROM attendance WHERE account_id=? ORDER BY day DESC LIMIT 14", user.id)).map(attOut) }));
  route("POST", "/api/me/attendance", {}, async ({ body, user }) => {
    const act = body.action === "out" ? "out" : "in", d = dayStr(), lat = Number(body.lat), lng = Number(body.lng), ok = body.lat != null && body.lng != null && Number.isFinite(lat) && Number.isFinite(lng), row = await one("SELECT * FROM attendance WHERE account_id=? AND day=?", user.id, d);
    await inZone(user.id, act, ok, lat, lng);
    if (act === "in") {
      if (row && !row.out_at) throw bad("سجّلت حضورك بالفعل اليوم");
      if (row) await run("UPDATE attendance SET out_at=NULL,out_lat=NULL,out_lng=NULL WHERE id=?", row.id);
      else await run("INSERT INTO attendance (account_id,day,in_lat,in_lng) VALUES (?,?,?,?)", user.id, d, ok ? lat : null, ok ? lng : null);
      if (ok) await putLoc(user.id, lat, lng);
    } else {
      if (!row || row.out_at) throw bad("لا يوجد حضور مفتوح لتسجيل الانصراف");
      await run("UPDATE attendance SET out_at=CURRENT_TIMESTAMP,out_lat=?,out_lng=? WHERE id=?", ok ? lat : null, ok ? lng : null, row.id); await run("DELETE FROM tech_locations WHERE account_id=?", user.id);
    }
    return { ok: true, today: attOut(await one("SELECT * FROM attendance WHERE account_id=? AND day=?", user.id, d)) };
  });
  route("GET", "/api/attendance", { cap: "reports" }, async ({ query }) => {
    const { month, from, to } = mr(query.month);
    const rows = (await q("SELECT t.*, a.display_name name, a.role FROM attendance t JOIN accounts a ON a.id=t.account_id WHERE t.day>=? AND t.day<? ORDER BY t.day DESC, a.display_name", from, to)).map(r => ({ ...attOut(r), name: r.name, role: r.role }));
    const by = {}; for (const r of rows) { const b = by[r.name] ||= { name: r.name, days: 0, minutes: 0 }; b.days++; b.minutes += r.minutes || 0; }
    return { month, rows, summary: Object.values(by).sort((a, b) => b.days - a.days) };
  });
  route("GET", "/api/attendance/zones", { cap: "orders.assign" }, async () => {
    const techs = await q("SELECT id, display_name name FROM accounts WHERE role IN ('technician','supervisor','follower','warehouse','accountant') AND disabled=0 ORDER BY display_name"), zs = await q("SELECT * FROM attendance_zones");
    return techs.map(t => ({ id: t.id, name: t.name, in: zoneOut(zs.find(z => z.account_id === t.id && z.kind === "in")), out: zoneOut(zs.find(z => z.account_id === t.id && z.kind === "out")) }));
  });
  route("PUT", "/api/attendance/zones", { cap: "orders.assign" }, async ({ body, user }) => {
    const id = intId(body.accountId), kind = body.kind === "out" ? "out" : "in", lat = Number(body.lat), lng = Number(body.lng), r = Math.floor(num(body.radius, 150));
    if (!await one("SELECT 1 x FROM accounts WHERE id=?", id)) throw notFound("حساب غير موجود");
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw bad("إحداثيات غير صالحة");
    if (r < 30 || r > 20000) throw bad("نصف القطر من 30 إلى 20000 متر");
    if (await zoneOf(id, kind)) await run("UPDATE attendance_zones SET label=?,lat=?,lng=?,radius_m=? WHERE account_id=? AND kind=?", str(body.label, 120), lat, lng, r, id, kind); else await run("INSERT INTO attendance_zones (account_id,kind,label,lat,lng,radius_m) VALUES (?,?,?,?,?,?)", id, kind, str(body.label, 120), lat, lng, r);
    await audit(user, "attendance_zone", "account", id, `${kind} ${r}م`); return { ok: true };
  });
  route("DELETE", "/api/attendance/zones", { cap: "orders.assign" }, async ({ body, query, user }) => { const id = intId(body?.accountId ?? query.accountId), kind = (body?.kind ?? query.kind) === "out" ? "out" : "in"; await run("DELETE FROM attendance_zones WHERE account_id=? AND kind=?", id, kind); await audit(user, "attendance_zone_off", "account", id, kind); return { ok: true }; });
  route("POST", "/api/me/location", { cap: "tech.self" }, async ({ body, user }) => {   // يُقبل فقط أثناء وردية مفتوحة
    const row = await one("SELECT out_at FROM attendance WHERE account_id=? AND day=?", user.id, dayStr()); if (!row || row.out_at) return { ok: false };
    await putLoc(user.id, Number(body.lat), Number(body.lng)); return { ok: true };
  });
  route("GET", "/api/tech-map", { cap: "orders.assign" }, async () => {
    const rows = await q("SELECT a.id, a.display_name name, a.phone, l.lat, l.lng, l.updated_at, (SELECT COUNT(*) FROM orders o WHERE o.assigned_to=a.id AND o.status IN ('assigned','opened','in_progress','needs_parts','parts_available')) open_orders, (SELECT COUNT(*) FROM attendance t WHERE t.account_id=a.id AND t.day=? AND t.out_at IS NULL) on_shift FROM accounts a LEFT JOIN tech_locations l ON l.account_id=a.id WHERE a.role='technician' AND a.disabled=0 ORDER BY a.display_name", dayStr());
    return rows.map(r => ({ id: r.id, name: r.name, phone: r.phone, lat: r.lat, lng: r.lng, updatedAt: r.updated_at, openOrders: Number(r.open_orders), onShift: Number(r.on_shift) > 0 }));
  });
  route("GET", "/api/orders/:id/nearest", { cap: "orders.assign" }, async ({ params }) => {
    const o = await one("SELECT * FROM orders WHERE id=?", intId(params.id)); if (!o) throw notFound();
    const c = coordsFromUrl(o.location_url), techs = await q("SELECT a.id, a.display_name name, l.lat, l.lng, l.updated_at, (SELECT COUNT(*) FROM orders x WHERE x.assigned_to=a.id AND x.status IN ('assigned','opened','in_progress','needs_parts','parts_available')) open_orders FROM accounts a LEFT JOIN tech_locations l ON l.account_id=a.id WHERE a.role='technician' AND a.disabled=0");
    const out = techs.map(t => ({ id: t.id, name: t.name, openOrders: Number(t.open_orders), updatedAt: t.updated_at, distanceKm: c && t.lat != null ? Math.round(km(c[0], c[1], t.lat, t.lng) * 10) / 10 : null })).sort((a, b) => (a.distanceKm ?? 1e9) - (b.distanceKm ?? 1e9) || a.openOrders - b.openOrders);
    return { hasCoords: !!c, coords: c, techs: out };
  });

  /* ───── الأهداف الشهرية ───── */
  const progress = async (month) => {
    const { from, to } = mr(month), techs = await q("SELECT id, display_name name FROM accounts WHERE role='technician' AND disabled=0 ORDER BY display_name");
    const act = await q("SELECT technician_id id, COUNT(*) v, COALESCE(SUM(customer_charge+company_price),0) rev FROM visits WHERE status='completed' AND submitted_at>=? AND submitted_at<? GROUP BY technician_id", from, to);
    const goals = await q("SELECT * FROM goals WHERE month=?", mr(month).month);
    const rows = techs.map(t => { const a = act.find(x => x.id === t.id), g = goals.find(x => x.account_id === t.id), visits = Number(a?.v || 0), rev = Number(a?.rev || 0), vt = Number(g?.visits_target || 0), rt = Number(g?.revenue_target || 0); return { id: t.id, name: t.name, visits, revenue: rev, visitsTarget: vt, revenueTarget: rt, visitsPct: vt ? Math.round(visits / vt * 100) : null, revenuePct: rt ? Math.round(rev / rt * 100) : null }; }).sort((a, b) => b.visits - a.visits || b.revenue - a.revenue);
    rows.forEach((r, i) => r.rank = i + 1); return { month: mr(month).month, rows };
  };
  route("GET", "/api/goals", { cap: "orders.read" }, async ({ query }) => progress(query.month));
  route("PUT", "/api/goals", { cap: "orders.assign" }, async ({ body, user }) => {
    const id = intId(body.accountId), { month } = mr(body.month), v = Math.max(0, Math.floor(num(body.visits))), r = Math.max(0, money(body.revenue));
    if (!await one("SELECT 1 x FROM accounts WHERE id=? AND role='technician'", id)) throw notFound("فني غير موجود");
    if (await one("SELECT 1 x FROM goals WHERE account_id=? AND month=?", id, month)) await run("UPDATE goals SET visits_target=?,revenue_target=? WHERE account_id=? AND month=?", v, r, id, month); else await run("INSERT INTO goals (account_id,month,visits_target,revenue_target) VALUES (?,?,?,?)", id, month, v, r);
    await notify(id, "goal", "هدف الشهر", `هدفك لشهر ${month}: ${v} زيارة${r ? ` وإيراد ${r}` : ""}`); await audit(user, "goal_set", "account", id, `${month} ${v}/${r}`); return { ok: true };
  });
  route("GET", "/api/me/goals", { cap: "tech.self" }, async ({ query, user }) => { const p = await progress(query.month); return { month: p.month, me: p.rows.find(r => r.id === user.id) || null, team: p.rows.length, top: p.rows.slice(0, 3).map(r => ({ rank: r.rank, name: r.name, visits: r.visits })) }; });

  /* ───── إعلانات داخلية ───── */
  route("GET", "/api/announcements", {}, async ({ user }) => {
    const rows = await q("SELECT n.*, a.display_name author, (SELECT COUNT(*) FROM announcement_reads r WHERE r.announcement_id=n.id) reads, (SELECT COUNT(*) FROM announcement_reads r WHERE r.announcement_id=n.id AND r.account_id=?) mine FROM announcements n LEFT JOIN accounts a ON a.id=n.created_by ORDER BY n.pinned DESC, n.id DESC LIMIT 50", user.id);
    const total = Number((await one("SELECT COUNT(*) n FROM accounts WHERE disabled=0")).n), mgr = can(user, "orders.assign");
    return rows.map(r => ({ id: r.id, title: r.title, body: r.body, pinned: !!r.pinned, author: r.author, at: r.created_at, read: Number(r.mine) > 0, ...(mgr ? { readCount: Number(r.reads), total } : {}) }));
  });
  route("POST", "/api/announcements", { cap: "orders.assign" }, async ({ body, user }) => {
    const title = need(body.title, "العنوان", 200), text = need(body.body, "النص", 2000), r = await run("INSERT INTO announcements (title,body,pinned,created_by) VALUES (?,?,?,?)", title, text, body.pinned ? 1 : 0, user.id), id = insId(r);
    await run("INSERT INTO announcement_reads (announcement_id,account_id) VALUES (?,?)", id, user.id);
    for (const a of await q("SELECT id FROM accounts WHERE disabled=0 AND id<>?", user.id)) await notify(a.id, "announcement", `📢 ${title}`, text); await audit(user, "announcement", "announcement", id, title); return { id };
  });
  route("POST", "/api/announcements/:id/read", {}, async ({ params, user }) => { const id = intId(params.id); if (!await one("SELECT 1 x FROM announcement_reads WHERE announcement_id=? AND account_id=?", id, user.id)) await run("INSERT INTO announcement_reads (announcement_id,account_id) VALUES (?,?)", id, user.id); return { ok: true }; });
  route("DELETE", "/api/announcements/:id", { cap: "orders.assign" }, async ({ params }) => { const id = intId(params.id); await run("DELETE FROM announcement_reads WHERE announcement_id=?", id); await run("DELETE FROM announcements WHERE id=?", id); return { ok: true }; });
}
