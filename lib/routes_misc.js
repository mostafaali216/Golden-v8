import { randomBytes } from "node:crypto";
import { DEFAULT_APPLIANCES, HttpError, bad, notFound, need, str, intId, num, dateOnly, STATUS_LABELS } from "./util.js";
import { makeRateLimiter } from "./security.js";
import { putObject, getObject } from "./storage.js";
import { extractSerialLabel } from "./serial_ai.js";

/** الأرشيف، الشكاوى، تقييم العميل، الفواتير، الاستيراد، النسخ الاحتياطي، أدلة السيريال */
export function registerMisc({ q, one, run, tx, route, event, orderOut, ORDER_SELECT, possibleDuplicates, validateOrder, nextOrderNumber }) {
  const CLOSED = ["completed", "cancelled", "not_completed"];

  /* ───── الأرشيف ───── */
  function archiveQuery(query, paged) {
    const w = [`v.status IN ('completed','cancelled','not_completed')`], p = [];
    if (query.status && CLOSED.includes(query.status)) { w.push("v.status=?"); p.push(query.status); }
    if (query.technician) { w.push("v.technician_id=?"); p.push(intId(query.technician)); }
    if (query.from) { w.push("DATE(v.submitted_at)>=?"); p.push(dateOnly(query.from)); }
    if (query.to) { w.push("DATE(v.submitted_at)<=?"); p.push(dateOnly(query.to)); }
    if (query.repeat === "1") w.push("v.is_repeat=1");
    if (query.search) { const s = `%${String(query.search).slice(0, 80)}%`, exact = String(query.search).trim(), visitId = exact.toUpperCase().replace(/^GLD-/, "").replace(/^0+/, "") || "0"; w.push("(o.customer_name LIKE ? OR o.phone1 LIKE ? OR o.phone2 LIKE ? OR v.serial_number LIKE ? OR v.report LIKE ? OR o.global_visit_number LIKE ? OR v.global_visit_number LIKE ? OR CAST(o.order_number AS CHAR)=? OR CAST(v.id AS CHAR)=? OR CAST(o.id AS CHAR)=?)"); p.push(s, s, s, s, s, s, s, exact, visitId, exact); }
    const where = `WHERE ${w.join(" AND ")}`;
    const base = `FROM visits v JOIN orders o ON o.id=v.order_id JOIN accounts t ON t.id=v.technician_id ${where}`;
    const rawLimit = Number(query.limit), rawOffset = Number(query.offset);
    const limit = paged ? (Number.isFinite(rawLimit) ? Math.min(200, Math.max(1, Math.trunc(rawLimit))) : 50) : 20000;
    const offset = paged && Number.isFinite(rawOffset) ? Math.min(2_147_483_647, Math.max(0, Math.trunc(rawOffset))) : 0;
    return { totalSql: paged ? `SELECT COUNT(*) n ${base}` : null, params: p, rowsSql: `SELECT v.id visit_id, COALESCE(o.global_visit_number,v.global_visit_number) global_visit_number, v.status, v.report, v.is_repeat, v.submitted_at, v.brand, v.model, v.serial_number, v.parts_cost, v.customer_charge, v.customer_rating, o.id order_id, o.order_number, o.customer_name, o.phone1, o.address, o.product_type, o.visit_type, t.display_name technician_name ${base} ORDER BY v.submitted_at DESC, v.id DESC LIMIT ${limit} OFFSET ${offset}`, limit, offset };
  }
  route("GET", "/api/archive", { cap: "archive" }, async ({ query }) => {
    const a = archiveQuery(query, true), total = (await one(a.totalSql, ...a.params)).n;
    const rows = await q(a.rowsSql, ...a.params);
    return { total, items: rows.map(r => ({ visitId: r.visit_id, visitNumber: `GLD-${String(r.visit_id).padStart(6, "0")}`, globalVisitNumber: r.global_visit_number, orderId: r.order_id, orderNumber: Number(r.order_number ?? r.order_id), status: r.status, statusLabel: STATUS_LABELS[r.status], customerName: r.customer_name, phone1: r.phone1, address: r.address, productType: r.product_type, brand: r.brand, model: r.model, serialNumber: r.serial_number, technicianName: r.technician_name, report: r.report, isRepeat: !!r.is_repeat, rating: r.customer_rating, partsCost: r.parts_cost, customerCharge: r.customer_charge, submittedAt: r.submitted_at })) };
  });

  /* ───── أرشيف الفني الشخصي ───── */
  route("GET", "/api/tech/visits", { cap: "mine" }, async ({ query, user }) => {
    const where = ["v.technician_id=?"], params = [user.id];
    if (query.date) { where.push("DATE(v.submitted_at)=?"); params.push(dateOnly(query.date)); }
    if (query.name) { where.push("o.customer_name LIKE ?"); params.push(`%${String(query.name).slice(0, 80)}%`); }
    if (query.phone) { const value = `%${String(query.phone).slice(0, 80)}%`; where.push("(o.phone1 LIKE ? OR o.phone2 LIKE ?)"); params.push(value, value); }
    if (query.report) { where.push("v.report LIKE ?"); params.push(`%${String(query.report).slice(0, 120)}%`); }
    if (query.visitNumber) { const value = `%${String(query.visitNumber).slice(0, 80)}%`, exact = String(query.visitNumber).trim(), localId = exact.toUpperCase().replace(/^GLD-/, "").replace(/^0+/, "") || "0"; where.push("(o.global_visit_number LIKE ? OR v.global_visit_number LIKE ? OR CAST(v.id AS CHAR)=? OR CAST(o.order_number AS CHAR)=?)"); params.push(value, value, localId, exact); }
    const filter = `FROM visits v JOIN orders o ON o.id=v.order_id JOIN accounts t ON t.id=v.technician_id WHERE ${where.join(" AND ")}`;
    const total = Number((await one(`SELECT COUNT(*) n ${filter}`, ...params)).n || 0);
    const limit = Math.min(100, Math.max(1, Math.trunc(Number(query.limit) || 40)));
    const page = Math.max(1, Math.trunc(Number(query.page) || 1));
    const offset = Math.min(2_147_483_647, (page - 1) * limit);
    const rows = await q(`SELECT v.id visit_id,COALESCE(o.global_visit_number,v.global_visit_number) global_visit_number,v.status,v.report,v.parts_json,v.customer_charge,v.customer_signature_absent,v.customer_signature_reason,v.submitted_at,v.brand,v.model,v.serial_number,o.id order_id,o.order_number,o.customer_name,o.phone1,o.phone2,o.email,o.address,o.product_type,o.visit_type,t.display_name technician_name ${filter} ORDER BY v.submitted_at DESC,v.id DESC LIMIT ${limit} OFFSET ${offset}`, ...params);
    const items = await Promise.all(rows.map(async r => ({
      visitId: r.visit_id, visitNumber: `GLD-${String(r.visit_id).padStart(6, "0")}`, globalVisitNumber: r.global_visit_number,
      orderId: r.order_id, orderNumber: Number(r.order_number ?? r.order_id), status: r.status, statusLabel: STATUS_LABELS[r.status],
      customerName: r.customer_name, phone1: r.phone1, phone2: r.phone2, email: r.email, address: r.address,
      productType: r.product_type, visitType: r.visit_type, brand: r.brand, model: r.model, serialNumber: r.serial_number,
      technicianName: r.technician_name, report: r.report, parts: r.parts_json ? JSON.parse(r.parts_json) : [],
      customerCharge: Number(r.customer_charge || 0), customerSignatureAbsent: !!r.customer_signature_absent,
      customerSignatureReason: r.customer_signature_reason, submittedAt: r.submitted_at,
      files: (await q("SELECT id,kind,file_name,mime FROM visit_files WHERE visit_id=? ORDER BY id", r.visit_id)).map(f => ({ id: f.id, kind: f.kind, name: f.file_name, mime: f.mime, url: `/api/files/${f.id}` })),
    })));
    return { total, page, limit, items };
  });

  /* ───── أمثلة توجيهية لقراءة ملصقات الأجهزة ───── */
  const LABEL_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);
  const serialAiLimit = makeRateLimiter({ windowMs: 60_000, max: 10 });
  route("GET", "/api/serial-ai/examples", { cap: "*" }, async () => (await q("SELECT e.id,e.brand_id,e.model_id,e.title,e.brand_example,e.model_example,e.serial_example,e.regions_json,e.created_at,b.name brand,m.name model FROM serial_ai_examples e JOIN brands b ON b.id=e.brand_id LEFT JOIN models m ON m.id=e.model_id WHERE e.active=1 ORDER BY b.name,m.name,e.id DESC")).map(e => ({
    id: e.id, brandId: e.brand_id, modelId: e.model_id, brand: e.brand, model: e.model, title: e.title,
    brandExample: e.brand_example, modelExample: e.model_example, serialExample: e.serial_example,
    regions: JSON.parse(e.regions_json), imageUrl: `/api/serial-ai/examples/${e.id}/image`, createdAt: e.created_at,
  })));
  route("POST", "/api/serial-ai/examples", { cap: "*", maxBody: 4e6 }, async ({ body }) => {
    const brandId = intId(body.brandId), modelId = body.modelId ? intId(body.modelId) : null;
    if (!await one("SELECT 1 x FROM brands WHERE id=? AND active=1", brandId)) throw notFound("الماركة غير موجودة");
    if (modelId && !await one("SELECT 1 x FROM models WHERE id=? AND brand_id=? AND active=1", modelId, brandId)) throw bad("الموديل لا يتبع الماركة المختارة");
    const match = String(body.imageBase64 || "").match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/);
    if (!match || !LABEL_MIMES.has(match[1])) throw bad("أرفق صورة مثال بصيغة JPG أو PNG أو WebP");
    const image = Buffer.from(match[2], "base64");
    if (image.length < 100 || image.length > 2e6) throw bad("حجم صورة المثال غير مقبول (حتى 2 ميجابايت)");
    const regions = Array.isArray(body.regions) ? body.regions : [];
    const checked = [];
    for (const fieldName of ["brand", "model", "serial"]) {
      const region = regions.find(x => x?.field === fieldName);
      if (!region) throw bad("ارسم مربعًا أحمر لكل من الماركة والموديل والسيريال");
      const x = Number(region.x), y = Number(region.y), w = Number(region.w), h = Number(region.h);
      if (![x, y, w, h].every(Number.isFinite) || x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > 1.001 || y + h > 1.001) throw bad("إحداثيات إحدى علامات المثال غير صالحة");
      checked.push({ field: fieldName, x, y, w, h });
    }
    const key = `serial-ai-examples/${randomBytes(24).toString("hex")}`;
    await putObject(key, image, match[1]);
    const result = await run("INSERT INTO serial_ai_examples (brand_id,model_id,title,image_path,mime,brand_example,model_example,serial_example,regions_json) VALUES (?,?,?,?,?,?,?,?,?)", brandId, modelId, need(body.title, "اسم المثال", 180), key, match[1], need(body.brandExample, "قيمة الماركة في المثال", 120), need(body.modelExample, "قيمة الموديل في المثال", 120), need(body.serialExample, "قيمة السيريال في المثال", 180), JSON.stringify(checked));
    return { id: Number(result.insertId ?? result.lastInsertRowid) };
  });
  route("DELETE", "/api/serial-ai/examples/:id", { cap: "*" }, async ({ params }) => {
    const id = intId(params.id);
    if (!await one("SELECT 1 x FROM serial_ai_examples WHERE id=? AND active=1", id)) throw notFound();
    await run("UPDATE serial_ai_examples SET active=0 WHERE id=?", id);
    return { ok: true, hidden: true };
  });
  route("GET", "/api/serial-ai/examples/:id/image", { cap: "*" }, async ({ params, res }) => {
    const example = await one("SELECT image_path,mime FROM serial_ai_examples WHERE id=? AND active=1", intId(params.id));
    if (!example) throw notFound();
    const bytes = await getObject(example.image_path);
    if (!bytes) throw notFound();
    res.writeHead(200, { "Content-Type": example.mime, "Content-Length": bytes.length, "Cache-Control": "private, no-store" });
    res.end(bytes); return res;
  });
  route("POST", "/api/serial-ai/extract", { cap: "mine", maxBody: 12e6 }, async ({ body, ip }) => {
    if (serialAiLimit(ip)) throw new HttpError(429, "طلبات قراءة كثيرة؛ انتظر دقيقة ثم حاول مجددًا");
    const match = String(body.imageBase64 || "").match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/);
    if (!match) throw bad("أرفق صورة سيريال بصيغة JPG أو PNG أو WebP");
    const image = Buffer.from(match[2], "base64");
    if (image.length < 100 || image.length > 5e6) throw bad("حجم صورة السيريال غير مقبول (حتى 5 ميجابايت)");
    const brand = String(body.brand || "").trim().slice(0, 120).toLocaleLowerCase();
    const model = String(body.model || "").trim().slice(0, 120).toLocaleLowerCase();
    const stored = await q("SELECT e.id,e.brand_example,e.model_example,e.serial_example,e.regions_json,e.image_path,e.mime,b.name brand,m.name model FROM serial_ai_examples e JOIN brands b ON b.id=e.brand_id LEFT JOIN models m ON m.id=e.model_id WHERE e.active=1 ORDER BY e.id DESC LIMIT 60");
    const ranked = stored.map(e => {
      const brandMatch = brand && e.brand.toLocaleLowerCase() === brand;
      const modelMatch = model && e.model?.toLocaleLowerCase() === model;
      return { ...e, score: (brandMatch ? 2 : 0) + (modelMatch ? 3 : 0) };
    }).sort((a, b) => b.score - a.score || Number(b.id) - Number(a.id)).slice(0, 3);
    const examples = await Promise.all(ranked.map(async e => ({
      brandExample: e.brand_example, modelExample: e.model_example, serialExample: e.serial_example,
      regions: JSON.parse(e.regions_json), mime: e.mime, image: await getObject(e.image_path).catch(() => null),
    })));
    try { return await extractSerialLabel({ image, mime: match[1], examples: examples.filter(e => e.image) }); }
    catch (error) { throw new HttpError(502, error.message || "تعذر قراءة الملصق؛ اكتب القيم يدويًا"); }
  });
  const csvCell = v => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };   // يمنع حقن الصيغ في Excel
  route("GET", "/api/archive.csv", { cap: "archive" }, async ({ query, res }) => {
    const a = archiveQuery(query, false), rows = await q(a.rowsSql, ...a.params);
    const head = ["رقم الزيارة المحلي", "رقم مسلسل الزيارة العام", "رقم البلاغ", "التاريخ", "الحالة", "العميل", "الهاتف", "العنوان", "المنتج", "الماركة", "الموديل", "السيريال", "الفني", "مكررة", "التقييم", "تكلفة القطع", "المبلغ المحصل", "التقرير"];
    const lines = [head.map(csvCell).join(",")].concat(rows.map(r => [r.visit_id, r.global_visit_number, r.order_number ?? r.order_id, r.submitted_at, STATUS_LABELS[r.status], r.customer_name, r.phone1, r.address, r.product_type, r.brand, r.model, r.serial_number, r.technician_name, r.is_repeat ? "نعم" : "", r.customer_rating, r.parts_cost, r.customer_charge, r.report].map(csvCell).join(",")));
    const body = "﻿" + lines.join("\r\n");
    res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="golden-archive-${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "no-store" }); res.end(body); return res;
  });

  /* ───── الشكاوى ───── */
  const CATS = ["technician_conduct", "issue_unresolved", "customer_request", "other"], STAT = ["open", "in_progress", "resolved", "closed"], PRI = ["critical", "high", "normal"];
  const cOut = c => ({ id: c.id, orderId: c.order_id, orderNumber: Number(c.order_number ?? c.order_id), visitId: c.visit_id, technicianId: c.technician_id, customerName: c.customer_name, technicianName: c.technician_name, category: c.category, status: c.status, priority: c.priority, needsNewVisit: !!c.needs_new_visit, description: c.description, resolution: c.resolution, followUpDate: c.follow_up_date, createdBy: c.created_by_name, createdAt: c.created_at });
  const C_SELECT = "SELECT c.*, o.order_number, o.customer_name, t.display_name technician_name, u.display_name created_by_name FROM complaints c JOIN orders o ON o.id=c.order_id LEFT JOIN accounts t ON t.id=c.technician_id JOIN accounts u ON u.id=c.created_by";
  route("GET", "/api/complaints", { cap: "complaints" }, async ({ query }) => (await q(`${C_SELECT} ${query.status && query.status !== "all" ? "WHERE c.status=?" : ""} ORDER BY CASE c.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 ELSE 2 END, c.id DESC LIMIT 300`, ...(query.status && query.status !== "all" ? [query.status] : []))).map(cOut));
  route("POST", "/api/complaints", { cap: "complaint_create" }, async ({ body, user }) => {
    const oid = intId(body.orderId), o = await one("SELECT * FROM orders WHERE id=?", oid); if (!o) throw notFound("البلاغ غير موجود");
    if (!CATS.includes(body.category)) throw bad("اختر نوع الشكوى");
    const lastVisit = body.visitId ? await one("SELECT id, technician_id FROM visits WHERE id=? AND order_id=?", intId(body.visitId), oid) : await one("SELECT id, technician_id FROM visits WHERE order_id=? ORDER BY id DESC LIMIT 1", oid);
    if (body.visitId && !lastVisit) throw bad("الزيارة المختارة لا تتبع هذا البلاغ");
    const description = need(body.description, "وصف الشكوى", 3000);
    const id = await tx(async () => { const r = await run("INSERT INTO complaints (order_id,visit_id,technician_id,created_by,category,priority,needs_new_visit,description,follow_up_date) VALUES (?,?,?,?,?,?,?,?,?)", oid, lastVisit?.id ?? null, lastVisit?.technician_id ?? null, user.id, body.category, PRI.includes(body.priority) ? body.priority : "high", body.needsNewVisit ? 1 : 0, description, dateOnly(body.followUpDate)); await event({ orderId: oid, user, type: "complaint_opened", details: description.slice(0, 200) }); return Number(r.insertId ?? r.lastInsertRowid); });
    return { id };
  });
  route("PATCH", "/api/complaints/:id", { cap: "complaints" }, async ({ params, body }) => {
    const id = intId(params.id), c = await one("SELECT * FROM complaints WHERE id=?", id); if (!c) throw notFound();
    if (body.status && !STAT.includes(body.status)) throw bad("حالة غير صالحة"); if (["resolved", "closed"].includes(body.status) && !str(body.resolution ?? c.resolution)) throw bad("اكتب نتيجة المعالجة قبل الإغلاق");
    await run("UPDATE complaints SET status=COALESCE(?,status), resolution=COALESCE(?,resolution), priority=COALESCE(?,priority), follow_up_date=COALESCE(?,follow_up_date), updated_at=CURRENT_TIMESTAMP WHERE id=?", body.status ?? null, str(body.resolution, 3000), PRI.includes(body.priority) ? body.priority : null, body.followUpDate ? dateOnly(body.followUpDate) : null, id); return { ok: true };
  });
  route("GET", "/api/complaints/:id/comments", { cap: "complaints" }, async ({ params }) => q("SELECT c.body,c.author_role,c.created_at,a.display_name author FROM complaint_comments c JOIN accounts a ON a.id=c.author_id WHERE c.complaint_id=? ORDER BY c.id", intId(params.id)));
  route("POST", "/api/complaints/:id/comments", { cap: "complaints" }, async ({ params, body, user }) => { const id = intId(params.id); if (!await one("SELECT 1 x FROM complaints WHERE id=?", id)) throw notFound(); await run("INSERT INTO complaint_comments (complaint_id,author_id,author_role,body) VALUES (?,?,?,?)", id, user.id, user.role, need(body.body, "التعليق", 3000)); return { ok: true }; });
  route("DELETE", "/api/complaints/:id", { cap: "*" }, async ({ params, user }) => {
    const id = intId(params.id), c = await one("SELECT id,order_id,description FROM complaints WHERE id=?", id);
    if (!c) throw notFound("الشكوى غير موجودة");
    await tx(async () => {
      await run("INSERT INTO audit (action,entity,entity_id,details,actor_id) VALUES ('complaint_deleted','complaint',?,?,?)", id, `حذف الشكوى من البلاغ #${c.order_id}: ${c.description.slice(0,180)}`, user.id);
      await run("DELETE FROM complaints WHERE id=?", id);
    });
    return { ok: true };
  });
  route("POST", "/api/visits/:id/reopen", { cap: "followup" }, async ({ params, body, user }) => {
    const vid = intId(params.id), v = await one("SELECT * FROM visits WHERE id=?", vid);
    if (!v) throw notFound("الزيارة غير موجودة");
    if (!["completed", "not_completed", "cancelled"].includes(v.status)) throw new HttpError(409, "يمكن إعادة فتح زيارة مغلقة فقط");
    const technicianId = intId(body.technicianId), t = await one("SELECT id,display_name FROM accounts WHERE id=? AND role='technician' AND disabled=0", technicianId);
    if (!t) throw bad("اختر فنيًا نشطًا");
    const reason = need(body.reason, "سبب إعادة الفتح", 1000), scheduledFor = dateOnly(body.scheduledFor);
    await tx(async () => {
      await run("UPDATE visits SET status='reopened' WHERE id=?", vid);
      await run("UPDATE orders SET assigned_to=?,assigned_at=CURRENT_TIMESTAMP,status='assigned',scheduled_for=COALESCE(?,scheduled_for),opened_at=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?", technicianId, scheduledFor, v.order_id);
      await run("UPDATE complaints SET status=CASE WHEN status IN ('closed','resolved') THEN 'in_progress' ELSE status END,technician_id=?,needs_new_visit=1,updated_at=CURRENT_TIMESTAMP WHERE visit_id=?", technicianId, vid);
      await run("INSERT INTO visit_comments (visit_id,order_id,author_id,author_role,body) VALUES (?,?,?,?,?)", vid, v.order_id, user.id, user.role, `إعادة فتح البلاغ لفني ${t.display_name}: ${reason}`);
      await event({ orderId: v.order_id, visitId: vid, user, type: "visit_reopened", from: v.status, to: "reopened", details: `${reason} · إعادة الإسناد إلى ${t.display_name}` });
      const o = await one("SELECT order_number,customer_name FROM orders WHERE id=?", v.order_id);
      await run("INSERT INTO notifications (recipient_id,type,title,message) VALUES (?,?,?,?)", technicianId, "order_assigned", "زيارة معاد فتحها", `بلاغ #${o.order_number ?? v.order_id} · ${o.customer_name} · ${reason}`);
    });
    return { ok: true, technicianId, visitId: vid };
  });

  /* ───── تقييم العميل (رابط عام بدون تسجيل دخول) ───── */
  const publicLimit = makeRateLimiter({ windowMs: 60_000, max: 30 });
  const feedbackVisit = async token => { if (!/^[\w-]{20,80}$/.test(token)) throw notFound("الرابط غير صالح"); const v = await one("SELECT v.*, o.customer_name, t.display_name technician_name FROM visits v JOIN orders o ON o.id=v.order_id JOIN accounts t ON t.id=v.technician_id WHERE v.feedback_token=?", token); if (!v || !["completed", "pending_followup"].includes(v.status)) throw notFound("الرابط غير صالح"); return v; };
  route("GET", "/api/public/feedback/:token", { public: true }, async ({ params, ip }) => { if (publicLimit(ip)) throw new HttpError(429, "طلبات كثيرة"); const v = await feedbackVisit(params.token); return { customerName: String(v.customer_name).split(" ")[0], technicianName: v.technician_name, date: v.submitted_at, rated: v.customer_rating != null }; });
  route("POST", "/api/public/feedback/:token", { public: true }, async ({ params, body, ip }) => {
    if (publicLimit(ip)) throw new HttpError(429, "طلبات كثيرة"); const v = await feedbackVisit(params.token); if (v.customer_rating != null) throw new HttpError(409, "تم إرسال التقييم من قبل");
    const r = Math.trunc(num(body.rating)); if (r < 1 || r > 5) throw bad("اختر تقييمًا من 1 إلى 5");
    await run("UPDATE visits SET customer_rating=?, customer_feedback=? WHERE id=?", r, str(body.comment, 1000), v.id);
    if (r <= 2) for (const a of await q("SELECT id FROM accounts WHERE disabled=0 AND role IN ('admin','supervisor')")) await run("INSERT INTO notifications (recipient_id,type,title,message) VALUES (?,?,?,?)", a.id, "low_rating", "⚠️ تقييم منخفض من عميل", `${r}/5 — زيارة #${v.id}${str(body.comment, 120) ? ": " + str(body.comment, 120) : ""}`);
    if (r <= 2) { const t = await one("SELECT created_by FROM orders WHERE id=?", v.order_id); await run("INSERT INTO complaints (order_id,visit_id,technician_id,created_by,category,priority,description) VALUES (?,?,?,?,?,?,?)", v.order_id, v.id, v.technician_id, t?.created_by || 1, "technician_conduct", "high", `تقييم منخفض من العميل (${r}/5): ${str(body.comment, 500) || "بدون تعليق"}`); }
    return { ok: true };
  });
  route("GET", "/api/visits/:id/feedback-link", { cap: "followup" }, async ({ params }) => { const v = await one("SELECT feedback_token, customer_rating, customer_feedback FROM visits WHERE id=?", intId(params.id)); if (!v) throw notFound(); return { path: `/#/feedback/${v.feedback_token}`, rating: v.customer_rating, feedback: v.customer_feedback }; });

  /* ───── الفاتورة ───── */
  route("GET", "/api/visits/:id/invoice", { cap: "orders.read" }, async ({ params }) => {
    const v = await one("SELECT v.*, o.customer_name, o.phone1, o.email, o.address, o.product_type, o.appliance_type, o.visit_type, t.display_name technician_name FROM visits v JOIN orders o ON o.id=v.order_id JOIN accounts t ON t.id=v.technician_id WHERE v.id=?", intId(params.id)); if (!v) throw notFound();
    const parts = v.parts_json ? JSON.parse(v.parts_json) : [];
    const br = v.brand ? await one("SELECT id, logo_path, color FROM brands WHERE name=?", v.brand) : null;
    return { brandId: br?.logo_path ? br.id : null, brandColor: br?.color || null, applianceType: v.appliance_type, number: `GLD-${String(v.id).padStart(6, "0")}`, date: v.submitted_at, customerName: v.customer_name, phone: v.phone1, email: v.email, address: v.address, productType: v.product_type, visitType: v.visit_type, device: [v.brand, v.model].filter(Boolean).join(" "), serial: v.serial_number, technician: v.technician_name, report: v.report, parts, partsCost: v.parts_cost, total: v.customer_charge, visitId: v.id, orderId: v.order_id };
  });
  route("POST", "/api/visits/:id/invoice-log", { cap: "orders.read" }, async ({ params, body, user }) => { const v = await one("SELECT id, order_id FROM visits WHERE id=?", intId(params.id)); if (!v) throw notFound(); if (!["email", "whatsapp", "print"].includes(body.channel)) throw bad("قناة غير صالحة"); await run("INSERT INTO invoice_logs (visit_id,order_id,channel,recipient,actor_id) VALUES (?,?,?,?,?)", v.id, v.order_id, body.channel, str(body.recipient, 255), user.id); return { ok: true }; });
  route("GET", "/api/invoice-logs", { cap: "*" }, async () => q("SELECT l.*, a.display_name actor FROM invoice_logs l JOIN accounts a ON a.id=l.actor_id ORDER BY l.id DESC LIMIT 200"));

  /* ───── استيراد البلاغات (CSV يقرؤه المتصفح) ───── */
  route("POST", "/api/orders/import", { cap: "orders.write", maxBody: 8e6 }, async ({ body, user }) => {
    const rows = Array.isArray(body.rows) ? body.rows.slice(0, 1000) : []; if (!rows.length) throw bad("لا توجد صفوف للاستيراد");
    let created = 0, skipped = 0; const errors = [];
    /* منع أخطاء البيانات: الماركة/الموديل/الجهاز/العطل لازم تكون من القوائم المسجلة */
    const brandRows = await q("SELECT id, name FROM brands"), modelRows = await q("SELECT brand_id, name FROM models"), faultRows = await q("SELECT device_key, name FROM faults");
    const bId = new Map(brandRows.map(b => [b.name, b.id])), mSet = new Set(modelRows.map(m => `${m.brand_id}|${m.name}`)), fSet = new Set(faultRows.map(f => `${f.device_key}|${f.name}`)), fKeys = new Set(faultRows.map(f => f.device_key));
    let appliances = DEFAULT_APPLIANCES; try { const sv = await one("SELECT value FROM settings WHERE `key`='appliance_types'"); const v = JSON.parse(sv?.value || "null"); if (Array.isArray(v) && v.length) appliances = v; } catch {}
    const checkCatalog = r => {
      if (r.brand && bId.size && !bId.has(r.brand)) throw bad(`الماركة «${r.brand}» غير موجودة في القائمة`);
      if (r.model && r.brand && bId.has(r.brand) && !mSet.has(`${bId.get(r.brand)}|${r.model}`)) throw bad(`الموديل «${r.model}» لا يتبع ماركة ${r.brand}`);
      if (r.applianceType && !appliances.includes(r.applianceType)) throw bad(`نوع الجهاز «${r.applianceType}» غير موجود في القائمة`);
      const key = r.productType === "أجهزة منزلية" ? r.applianceType : r.productType;
      if (r.reportedFault && key && fKeys.has(key) && !fSet.has(`${key}|${r.reportedFault}`)) throw bad(`العطل «${r.reportedFault}» ليس ضمن أعطال ${key}`);
    };
    for (const [i, r] of rows.entries()) {
      try {
        const result = await tx(async () => {
          checkCatalog(r);
          const o = validateOrder(r);
          if (o.external_id && await one("SELECT 1 x FROM orders WHERE external_id=?", o.external_id)) return { skipped: true };
          if ((await possibleDuplicates(o)).some(d => d.reasons.length && !["completed", "cancelled"].includes(d.status))) return { skipped: true };   // لا نكرر بلاغًا مفتوحًا لنفس العميل
          const orderNumber = await nextOrderNumber();
          const result = await run("INSERT INTO orders (order_number,external_id,customer_name,phone1,phone2,email,address,location_url,product_type,visit_type,brand,appliance_type,reported_fault,model,serial_number,serial_key,global_visit_number,scheduled_for,notes,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", orderNumber, o.external_id, o.customer_name, o.phone1, o.phone2, o.email, o.address, o.location_url, o.product_type, o.visit_type, o.brand, o.appliance_type, o.reported_fault, o.model, o.serial_number, o.serial_key, o.global_visit_number, o.scheduled_for, o.notes, user.id);
          const id = Number(result.insertId ?? result.lastInsertRowid); await event({ orderId: id, user, type: "order_created", to: "new", details: "استيراد" });
          return { created: true };
        });
        if (result.skipped) skipped++; else created++;
      } catch (e) { errors.push({ row: i + 1, message: e.message }); }
    }
    return { created, skipped, errors: errors.slice(0, 50), errorCount: errors.length };
  });

  /* ───── النسخ الاحتياطي (المدير فقط) ───── */
  const BACKUP_TABLES = ["accounts", "sessions", "settings", "brands", "models", "orders", "visits", "visit_files", "visit_comments", "events", "pricing", "wh_items", "wh_requests", "wh_lines", "custody", "waste", "issue_logs", "expenses", "cash_tx", "advances", "deductions", "audit", "notifications", "complaints", "complaint_comments", "invoice_logs", "serial_guides", "serial_ai_examples", "chat_conversations", "chat_participants", "chat_messages"];
  route("GET", "/api/backup", { cap: "*" }, async ({ res, user }) => {
    const tables = await tx(async () => {
      await run("INSERT INTO audit (action,entity,details,actor_id) VALUES ('backup','system','تنزيل نسخة JSON احتياطية',?)", user.id);
      const out = {};
      for (const table of BACKUP_TABLES) out[table] = await q(`SELECT * FROM ${table}`);
      return out;
    });
    const payload = JSON.stringify({ format: "golden-json-backup-v1", exportedAt: new Date().toISOString(), note: "بيانات الجداول فقط؛ لا تتضمن بايتات ملفات الزيارات أو صور أدلة السيريال أو مرفقات المحادثات والصور الشخصية المحفوظة في التخزين الكائني.", tables });
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(payload), "Content-Disposition": `attachment; filename="golden-backup-${new Date().toISOString().slice(0, 10)}.json"`, "Cache-Control": "no-store" }); res.end(payload); return res;
  });

  /* ───── أدلة قراءة السيريال ───── */
  const IMG = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp" };
  route("GET", "/api/serial-guides", { cap: "catalog.read" }, async ({ query }) => (await q(`SELECT g.id, g.brand_id, b.name brand, g.title, g.note, g.image_path FROM serial_guides g JOIN brands b ON b.id=g.brand_id ${query.brandId ? "WHERE g.brand_id=?" : ""} ORDER BY b.name, g.id`, ...(query.brandId ? [intId(query.brandId)] : []))).map(g => ({ id: g.id, brandId: g.brand_id, brand: g.brand, title: g.title, note: g.note, imageUrl: g.image_path ? `/api/serial-guides/${g.id}/image` : null })));
  route("POST", "/api/serial-guides", { cap: "*", maxBody: 12e6 }, async ({ body }) => {
    const bid = intId(body.brandId); if (!await one("SELECT 1 x FROM brands WHERE id=?", bid)) throw notFound("الماركة غير موجودة");
    let key = null, mime = null;
    if (body.imageBase64) { const m = String(body.imageBase64).match(/^data:([^;]+);base64,(.+)$/s); if (!m || !IMG[m[1]]) throw bad("الصورة يجب أن تكون JPG أو PNG أو WebP"); const buf = Buffer.from(m[2], "base64"); if (buf.length < 100 || buf.length > 5e6) throw bad("حجم الصورة غير مقبول (حتى 5MB)"); mime = m[1]; key = randomBytes(32).toString("hex"); await putObject(key, buf, mime); }
    const result = await run("INSERT INTO serial_guides (brand_id,title,note,image_path,mime) VALUES (?,?,?,?,?)", bid, need(body.title, "عنوان الدليل", 160), str(body.note, 1000), key, mime);
    return { id: Number(result.insertId ?? result.lastInsertRowid) };
  });
  route("DELETE", "/api/serial-guides/:id", { cap: "*" }, async ({ params }) => { const id = intId(params.id), g = await one("SELECT image_path FROM serial_guides WHERE id=?", id); if (!g) throw notFound(); await run("DELETE FROM serial_guides WHERE id=?", id); return { ok: true }; });
  /* ───── لوجو الماركة (يظهر في نموذج الزيارة والفاتورة بدل لوجو المركز) ───── */
  route("PUT", "/api/catalog/brands/:id/logo", { cap: "*", maxBody: 6e6 }, async ({ params, body }) => {
    const id = intId(params.id), b = await one("SELECT id FROM brands WHERE id=?", id); if (!b) throw notFound("الماركة غير موجودة");
    const m = String(body.imageBase64 || "").match(/^data:([^;]+);base64,(.+)$/s); if (!m || !IMG[m[1]]) throw bad("اللوجو يجب أن يكون PNG أو JPG أو WebP");
    const buf = Buffer.from(m[2], "base64"); if (buf.length < 100 || buf.length > 4e6) throw bad("حجم اللوجو غير مقبول (حتى 4MB)");
    const key = `brand-logos/${randomBytes(24).toString("hex")}`; await putObject(key, buf, m[1]);
    await run("UPDATE brands SET logo_path=?, logo_mime=? WHERE id=?", key, m[1], id); return { ok: true };
  });
  route("DELETE", "/api/catalog/brands/:id/logo", { cap: "*" }, async ({ params }) => { await run("UPDATE brands SET logo_path=NULL, logo_mime=NULL WHERE id=?", intId(params.id)); return { ok: true }; });
  route("GET", "/api/brands/:id/logo", { cap: "catalog.read" }, async ({ params, res }) => {
    const b = await one("SELECT logo_path, logo_mime FROM brands WHERE id=?", intId(params.id)); if (!b?.logo_path) throw notFound();
    const bytes = await getObject(b.logo_path); if (!bytes) throw notFound();
    res.writeHead(200, { "Content-Type": b.logo_mime || "image/png", "Content-Length": bytes.byteLength, "Cache-Control": "private, max-age=300" }); res.end(bytes); return res;
  });
  route("GET", "/api/serial-guides/:id/image", { cap: "catalog.read" }, async ({ params, res }) => {
    const g = await one("SELECT image_path, mime FROM serial_guides WHERE id=?", intId(params.id)); if (!g?.image_path) throw notFound();
    const bytes = await getObject(g.image_path); if (!bytes || !(Buffer.isBuffer(bytes) || bytes instanceof Uint8Array)) throw notFound();
    res.writeHead(200, { "Content-Type": g.mime || "application/octet-stream", "Content-Length": bytes.byteLength, "Cache-Control": "private, max-age=3600" }); res.end(bytes); return res;
  });
}
