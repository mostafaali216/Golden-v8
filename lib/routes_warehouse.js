import { HttpError, bad, notFound, need, str, intId, num, money } from "./util.js";

/** المخازن: الأصناف، طلبات الصرف، العهدة، التالف */
export function registerWarehouse({ db, q, one, run, tx, route, event }) {
  const transaction = fn => tx.length >= 2 ? tx(db, fn) : tx(fn);
  const audit = (user, action, entity, entityId, details, amount = null) => run("INSERT INTO audit (action,entity,entity_id,amount,details,actor_id) VALUES (?,?,?,?,?,?)", action, entity, entityId, amount, details, user.id);
  const itemByName = name => one("SELECT * FROM wh_items WHERE lower(name)=lower(?) AND active=1", name);
  const qty = (v, label = "الكمية") => { const n = Math.trunc(num(v)); if (n < 1 || n > 100000) throw bad(`${label} غير صالحة`); return n; };

  /* الأصناف */
  route("GET", "/api/wh/items", { cap: "wh.read" }, async () => (await q("SELECT * FROM wh_items ORDER BY active DESC, name")).map(i => ({ id: i.id, name: i.name, sku: i.sku, partCode: i.part_code, brand: i.brand, deviceType: i.device_type, warehouse: i.warehouse, unit: i.unit, quantity: i.quantity, minQuantity: i.min_quantity, unitPrice: i.unit_price, active: !!i.active, low: !!i.active && i.quantity <= i.min_quantity })));
  route("POST", "/api/wh/items", { cap: "wh.write" }, async ({ body, user }) => {
    try {
      const r = await run("INSERT INTO wh_items (name,sku,unit,quantity,min_quantity,unit_price,part_code,brand,device_type,warehouse) VALUES (?,?,?,?,?,?,?,?,?,?)", need(body.name, "اسم الصنف", 180), str(body.sku, 80), str(body.unit, 30) || "قطعة", Math.max(0, Math.trunc(num(body.quantity))), Math.max(0, Math.trunc(num(body.minQuantity))), Math.max(0, money(body.unitPrice)), str(body.partCode, 80), str(body.brand, 120), str(body.deviceType, 120), str(body.warehouse, 120));
      await audit(user, "item_created", "wh_item", Number(r.insertId), body.name, null); return { id: Number(r.insertId) };
    } catch (e) { if (e instanceof HttpError) throw e; throw new HttpError(409, "الصنف موجود بالفعل"); }
  });
  route("PATCH", "/api/wh/items/:id", { cap: "wh.write" }, async ({ params, body }) => {
    const id = intId(params.id); if (!await one("SELECT 1 x FROM wh_items WHERE id=?", id)) throw notFound("الصنف غير موجود");
    if (body.name != null) await run("UPDATE wh_items SET name=? WHERE id=?", need(body.name, "اسم الصنف", 180), id);
    if (body.sku !== undefined) await run("UPDATE wh_items SET sku=? WHERE id=?", str(body.sku, 80), id);
    if (body.unit != null) await run("UPDATE wh_items SET unit=? WHERE id=?", str(body.unit, 30) || "قطعة", id);
    if (body.minQuantity != null) await run("UPDATE wh_items SET min_quantity=? WHERE id=?", Math.max(0, Math.trunc(num(body.minQuantity))), id);
    if (body.unitPrice != null) await run("UPDATE wh_items SET unit_price=? WHERE id=?", Math.max(0, money(body.unitPrice)), id);
    for (const [k, col, n] of [["partCode", "part_code", 80], ["brand", "brand", 120], ["deviceType", "device_type", 120], ["warehouse", "warehouse", 120]]) if (body[k] !== undefined) await run(`UPDATE wh_items SET ${col}=? WHERE id=?`, str(body[k], n), id);
    if (body.active != null) await run("UPDATE wh_items SET active=? WHERE id=?", body.active ? 1 : 0, id);
    await run("UPDATE wh_items SET updated_at=CURRENT_TIMESTAMP WHERE id=?", id); return { ok: true };
  });
  route("POST", "/api/wh/items/:id/adjust", { cap: "wh.write" }, async ({ params, body, user }) => {
    const id = intId(params.id), it = await one("SELECT * FROM wh_items WHERE id=?", id); if (!it) throw notFound("الصنف غير موجود");
    const reason = need(body.reason, "سبب التعديل", 300);
    let next;
    if (body.set != null) {
      next = Math.trunc(num(body.set, -1));
      if (next < 0 || next > 10_000_000) throw bad("الكمية الناتجة غير صالحة");
      await run("UPDATE wh_items SET quantity=?, updated_at=CURRENT_TIMESTAMP WHERE id=?", next, id);
    } else {
      const delta = Math.trunc(num(body.delta));   // تحديث ذري حتى لا تضيع تعديلات متزامنة
      const upd = await run("UPDATE wh_items SET quantity=quantity+?, updated_at=CURRENT_TIMESTAMP WHERE id=? AND quantity+?>=0 AND quantity+?<=10000000", delta, id, delta, delta);
      if (!upd.changes) throw bad("الكمية الناتجة غير صالحة");
      next = (await one("SELECT quantity FROM wh_items WHERE id=?", id)).quantity;
    } await audit(user, "stock_adjusted", "wh_item", id, `${it.name}: ${it.quantity} ← ${next} (${reason})`); return { quantity: next };
  });

  /* الطلبات */
  const reqOut = async r => ({ id: r.id, kind: r.kind, status: r.status, report: r.report, orderId: r.order_id, orderNumber: r.order_number == null ? null : Number(r.order_number), visitId: r.visit_id, technicianId: r.technician_id, technicianName: r.technician_name, customerName: r.customer_name, createdAt: r.created_at, lines: (await q("SELECT l.*, i.quantity stock FROM wh_lines l LEFT JOIN wh_items i ON lower(i.name)=lower(l.item_name) AND i.active=1 WHERE l.request_id=? ORDER BY l.id", r.id)).map(l => ({ id: l.id, itemName: l.item_name, requestedQty: l.requested_qty, issuedQty: l.issued_qty, missingQty: l.missing_qty, stock: l.stock ?? null })) });
  const REQ_SELECT = "SELECT r.*, a.display_name technician_name, o.customer_name, o.order_number FROM wh_requests r JOIN accounts a ON a.id=r.technician_id LEFT JOIN orders o ON o.id=r.order_id";
  route("GET", "/api/wh/requests", { cap: "wh.read" }, async ({ query }) => {
    const w = [], p = []; if (query.status && query.status !== "all") { w.push(query.status === "open" ? "r.status IN ('requested','partially_issued')" : "r.status=?"); if (query.status !== "open") p.push(query.status); }
    if (query.kind) { w.push("r.kind=?"); p.push(query.kind); }
    return await Promise.all((await q(`${REQ_SELECT} ${w.length ? "WHERE " + w.join(" AND ") : ""} ORDER BY r.id DESC LIMIT 300`, ...p)).map(reqOut));
  });
  route("POST", "/api/wh/requests/:id/issue", { cap: "wh.write" }, async ({ params, body, user }) => {
    const id = intId(params.id), lines = Array.isArray(body.lines) ? body.lines : []; if (!lines.length) throw bad("حدد الكميات المصروفة");
    await transaction(async () => {
      const r = await one("SELECT * FROM wh_requests WHERE id=? FOR UPDATE", id); if (!r) throw notFound("الطلب غير موجود");
      if (!["requested", "partially_issued"].includes(r.status)) throw new HttpError(409, "هذا الطلب مغلق");
      for (const l of lines) {
        const line = await one("SELECT * FROM wh_lines WHERE id=? AND request_id=? FOR UPDATE", intId(l.lineId), id); if (!line) throw notFound("بند غير موجود");
        const want = Math.min(Math.max(0, Math.trunc(num(l.qty))), line.requested_qty - line.issued_qty); if (want <= 0) continue;
        const item = await one("SELECT * FROM wh_items WHERE lower(name)=lower(?) AND active=1 FOR UPDATE", line.item_name); if (!item) throw bad(`الصنف «${line.item_name}» غير معرّف في المخزن. أضفه أولاً`);
        const stockUpdate = await run("UPDATE wh_items SET quantity=quantity-?, updated_at=CURRENT_TIMESTAMP WHERE id=? AND active=1 AND quantity>=?", want, item.id, want);
        if (stockUpdate.changes === 0) { const current = await one("SELECT quantity FROM wh_items WHERE id=?", item.id); throw bad(`المتاح من «${item.name}» هو ${current?.quantity ?? 0} فقط`); }
        await run("UPDATE wh_lines SET issued_qty=issued_qty+? WHERE id=?", want, line.id);
        if (r.kind === "custody") await run("INSERT INTO custody (technician_id,item_name,quantity,unit) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE quantity=quantity+VALUES(quantity), updated_at=CURRENT_TIMESTAMP", r.technician_id, item.name, want, item.unit);
        await run("INSERT INTO issue_logs (request_id,order_id,visit_id,technician_id,item_name,quantity,unit_price,total_cost,actor_id,kind) VALUES (?,?,?,?,?,?,?,?,?,?)", id, r.order_id, r.visit_id, r.technician_id, item.name, want, item.unit_price, want * item.unit_price, user.id, r.kind === "custody" ? "custody_issue" : "issue");
      }
      const all = await q("SELECT * FROM wh_lines WHERE request_id=? FOR UPDATE", id), done = all.every(x => x.issued_qty >= x.requested_qty), any = all.some(x => x.issued_qty > 0);
      for (const x of all) await run("UPDATE wh_lines SET missing_qty=? WHERE id=?", Math.max(0, x.requested_qty - x.issued_qty), x.id);
      const status = done ? "issued" : any ? "partially_issued" : "requested";
      await run("UPDATE wh_requests SET status=?, updated_at=CURRENT_TIMESTAMP WHERE id=?", status, id);
      if (r.kind === "spare_part" && r.order_id && done) { const o = await one("SELECT status FROM orders WHERE id=? FOR UPDATE", r.order_id); if (o?.status === "needs_parts") { await run("UPDATE orders SET status='parts_available', updated_at=CURRENT_TIMESTAMP WHERE id=?", r.order_id); await event({ orderId: r.order_id, visitId: r.visit_id, user, type: "parts_issued", from: "needs_parts", to: "parts_available" }); } }
      await audit(user, "request_issued", "wh_request", id, `صرف ${status}`);
    });
    return { ok: true };
  });
  route("POST", "/api/wh/requests/:id/reject", { cap: "wh.write" }, async ({ params, body, user }) => {
    const id = intId(params.id), reason = need(body.reason, "سبب الرفض", 400);
    await transaction(async () => {
      const r = await one("SELECT * FROM wh_requests WHERE id=? FOR UPDATE", id); if (!r) throw notFound(); if (!["requested", "partially_issued"].includes(r.status)) throw new HttpError(409, "هذا الطلب مغلق");
      await run("UPDATE wh_requests SET status='rejected', report=CONCAT(COALESCE(report,''), CHAR(10), ?), updated_at=CURRENT_TIMESTAMP WHERE id=?", `سبب الرفض: ${reason}`, id); await audit(user, "request_rejected", "wh_request", id, reason);
    });
    return { ok: true };
  });
  route("GET", "/api/wh/issue-logs", { cap: "wh.read" }, async () => (await q("SELECT l.*, a.display_name technician_name, o.order_number FROM issue_logs l JOIN accounts a ON a.id=l.technician_id LEFT JOIN orders o ON o.id=l.order_id ORDER BY l.id DESC LIMIT 300")).map(l => ({ id: l.id, kind: l.kind, itemName: l.item_name, quantity: l.quantity, returnedQty: l.returned_qty, unitPrice: l.unit_price, totalCost: l.total_cost, technicianName: l.technician_name, orderId: l.order_id, orderNumber: l.order_number == null ? null : Number(l.order_number), issuedAt: l.issued_at })));
  route("POST", "/api/wh/issue-logs/:id/return", { cap: "wh.write" }, async ({ params, body, user }) => {   // إرجاع مصروف للمخزن
    const id = intId(params.id), n = qty(body.qty);
    await transaction(async () => {
      const l = await one("SELECT * FROM issue_logs WHERE id=? FOR UPDATE", id); if (!l) throw notFound(); if (l.kind === "custody_use") throw bad("هذا سجل استهلاك عهدة ولا يُرجع للمخزن");
      if (n > l.quantity - l.returned_qty) throw bad("الكمية أكبر من المتبقي للإرجاع");
      const logUpdate = await run("UPDATE issue_logs SET returned_qty=returned_qty+? WHERE id=? AND returned_qty+?<=quantity", n, id, n); if (logUpdate.changes === 0) throw bad("الكمية أكبر من المتبقي للإرجاع");
      const stockUpdate = await run("UPDATE wh_items SET quantity=quantity+?, updated_at=CURRENT_TIMESTAMP WHERE lower(name)=lower(?)", n, l.item_name); if (stockUpdate.changes === 0) throw bad("الصنف غير موجود في المخزن");
      if (l.kind === "custody_issue") { const custodyUpdate = await run("UPDATE custody SET quantity=quantity-?, updated_at=CURRENT_TIMESTAMP WHERE technician_id=? AND item_name=? AND quantity>=?", n, l.technician_id, l.item_name, n); if (custodyUpdate.changes === 0) throw bad("رصيد عهدة الفني أقل من الكمية المرتجعة"); }
      await audit(user, "issue_returned", "issue_log", id, `${l.item_name} × ${n}`);
    });
    return { ok: true };
  });
  route("GET", "/api/wh/stats", { cap: "wh.read" }, async () => ({ pendingReturns: (await one("SELECT COUNT(*) n FROM wh_returns WHERE status='pending'")).n, openRequests: (await one("SELECT COUNT(*) n FROM wh_requests WHERE status IN ('requested','partially_issued')")).n, lowStock: (await one("SELECT COUNT(*) n FROM wh_items WHERE active=1 AND quantity<=min_quantity")).n, issuedToday: (await one("SELECT COALESCE(SUM(quantity),0) n FROM issue_logs WHERE kind<>'custody_use' AND DATE(issued_at)=CURRENT_DATE")).n, wasteOpen: (await one("SELECT COALESCE(SUM(quantity-returned_qty),0) n FROM waste")).n }));

  /* العهدة */
  route("GET", "/api/wh/custody", { cap: "wh.read" }, async () => (await q("SELECT c.*, a.display_name technician_name, i.brand, i.device_type, i.part_code FROM custody c JOIN accounts a ON a.id=c.technician_id LEFT JOIN wh_items i ON lower(i.name)=lower(c.item_name) ORDER BY a.display_name, c.item_name")).filter(c => c.quantity > 0).map(c => ({ brand: c.brand, deviceType: c.device_type, partCode: c.part_code, id: c.id, technicianId: c.technician_id, technicianName: c.technician_name, itemName: c.item_name, quantity: c.quantity, unit: c.unit })));
  route("POST", "/api/wh/custody/adjust", { cap: "wh.write" }, async ({ body, user }) => {
    const tid = intId(body.technicianId), name = need(body.itemName, "اسم الصنف", 180), reason = need(body.reason, "السبب", 300);
    if (!await one("SELECT 1 x FROM accounts WHERE id=? AND role='technician'", tid)) throw bad("اختر فنيًا");
    const result = await transaction(async () => {
      const existing = await one("SELECT quantity FROM custody WHERE technician_id=? AND item_name=? FOR UPDATE", tid, name), cur = existing?.quantity ?? 0, next = body.set != null ? Math.trunc(num(body.set, -1)) : cur + Math.trunc(num(body.delta));
      if (next < 0 || next > 1_000_000) throw bad("الكمية الناتجة غير صالحة");
      await run("INSERT INTO custody (technician_id,item_name,quantity) VALUES (?,?,?) ON DUPLICATE KEY UPDATE quantity=VALUES(quantity), updated_at=CURRENT_TIMESTAMP", tid, name, next);
      await audit(user, "custody_adjusted", "custody", tid, `${name}: ${cur} ← ${next} (${reason})`); return next;
    });
    return { quantity: result };
  });

  /* التالف */
  route("GET", "/api/wh/waste", { cap: "wh.read" }, async () => (await q("SELECT w.*, a.display_name technician_name, o.order_number FROM waste w JOIN accounts a ON a.id=w.technician_id LEFT JOIN orders o ON o.id=w.order_id ORDER BY w.id DESC LIMIT 300")).map(w => ({ id: w.id, technicianName: w.technician_name, itemName: w.item_name, quantity: w.quantity, returnedQty: w.returned_qty, notes: w.notes, orderId: w.order_id, orderNumber: w.order_number == null ? null : Number(w.order_number), createdAt: w.created_at })));
  route("POST", "/api/wh/waste/:id/return", { cap: "wh.write" }, async ({ params, body, user }) => {
    const id = intId(params.id), n = qty(body.qty);
    await transaction(async () => {
      const w = await one("SELECT * FROM waste WHERE id=? FOR UPDATE", id); if (!w) throw notFound(); if (n > w.quantity - w.returned_qty) throw bad("الكمية أكبر من المتبقي");
      const update = await run("UPDATE waste SET returned_qty=returned_qty+? WHERE id=? AND returned_qty+?<=quantity", n, id, n); if (update.changes === 0) throw bad("الكمية أكبر من المتبقي");
      await audit(user, "waste_returned", "waste", id, `${w.item_name} × ${n}`);
    });
    return { ok: true };
  });

  /* واجهة الفني: عهدته وطلباته */
  route("GET", "/api/me/custody", { cap: "tech.self" }, async ({ user }) => ({ custody: (await q("SELECT item_name,quantity,unit FROM custody WHERE technician_id=? AND quantity>0 ORDER BY item_name", user.id)).map(c => ({ itemName: c.item_name, quantity: c.quantity, unit: c.unit })), waste: (await q("SELECT item_name,quantity,returned_qty,created_at FROM waste WHERE technician_id=? AND quantity>returned_qty ORDER BY id DESC LIMIT 50", user.id)).map(w => ({ itemName: w.item_name, quantity: w.quantity, returnedQty: w.returned_qty, createdAt: w.created_at })), requests: await Promise.all((await q(`${REQ_SELECT} WHERE r.technician_id=? ORDER BY r.id DESC LIMIT 30`, user.id)).map(reqOut)) }));
  route("POST", "/api/me/custody-request", { cap: "tech.self" }, async ({ body, user }) => {
    const lines = (Array.isArray(body.lines) ? body.lines : []).slice(0, 30).map(l => ({ name: need(l.itemName, "اسم الصنف", 180), qty: qty(l.qty) })); if (!lines.length) throw bad("أضف صنفًا واحدًا على الأقل");
    const id = await transaction(async () => { const insert = await run("INSERT INTO wh_requests (technician_id,kind,report) VALUES (?,'custody',?)", user.id, str(body.report, 500) || "طلب عهدة"); const rid = Number(insert.insertId); for (const l of lines) await run("INSERT INTO wh_lines (request_id,item_name,requested_qty) VALUES (?,?,?)", rid, l.name, l.qty); return rid; });
    return { id };
  });

  /* قائمة القطع للفني (بحث + الرصيد + الكود) */
  route("GET", "/api/me/parts", { cap: "tech.self" }, async ({ user }) => {
    const cu = await q("SELECT item_name, quantity FROM custody WHERE technician_id=?", user.id);
    return (await q("SELECT name, sku, part_code, brand, device_type, unit, quantity, unit_price FROM wh_items WHERE active=1 ORDER BY name")).map(i => ({ name: i.name, code: i.part_code || i.sku || "", sku: i.sku, brand: i.brand, deviceType: i.device_type, unit: i.unit, stock: i.quantity, price: i.unit_price, mine: cu.find(c => c.item_name.toLowerCase() === i.name.toLowerCase())?.quantity || 0 }));
  });

  /* طلبات الفني: تسليم تالف / إرجاع عهدة للمخزن */
  const whStaff = () => q("SELECT id FROM accounts WHERE disabled=0 AND role IN ('admin','warehouse')");
  const notify = (to, type, title, msg) => run("INSERT INTO notifications (recipient_id,type,title,message) VALUES (?,?,?,?)", to, type, title, String(msg).slice(0, 250));
  const pendingOf = async (tid, kind, name) => Number((await one("SELECT COALESCE(SUM(quantity),0) n FROM wh_returns WHERE technician_id=? AND kind=? AND lower(item_name)=lower(?) AND status='pending'", tid, kind, name)).n);
  route("POST", "/api/me/returns", { cap: "tech.self" }, async ({ body, user }) => {
    const kind = body.kind === "custody" ? "custody" : "defective", name = need(body.itemName, "اسم الصنف", 180), n = qty(body.qty);
    const have = kind === "custody" ? Number((await one("SELECT COALESCE(SUM(quantity),0) n FROM custody WHERE technician_id=? AND lower(item_name)=lower(?)", user.id, name)).n) : Number((await one("SELECT COALESCE(SUM(quantity-returned_qty),0) n FROM waste WHERE technician_id=? AND lower(item_name)=lower(?)", user.id, name)).n);
    if (n + await pendingOf(user.id, kind, name) > have) throw bad(`الكمية أكبر من رصيدك (${have}) مع الطلبات المعلقة`);
    const r = await run("INSERT INTO wh_returns (technician_id,kind,item_name,quantity,note) VALUES (?,?,?,?,?)", user.id, kind, name, n, str(body.note, 500));
    for (const w of await whStaff()) await notify(w.id, "wh_return", kind === "custody" ? "طلب إرجاع عهدة" : "تسليم قطع تالفة", `${user.display_name}: ${name} × ${n}`);
    return { id: Number(r.insertId ?? r.lastInsertRowid) };
  });
  route("GET", "/api/me/returns", { cap: "tech.self" }, async ({ user }) => (await q("SELECT id,kind,item_name,quantity,status,note,created_at FROM wh_returns WHERE technician_id=? ORDER BY id DESC LIMIT 40", user.id)).map(r => ({ id: r.id, kind: r.kind, itemName: r.item_name, quantity: r.quantity, status: r.status, note: r.note, createdAt: r.created_at })));
  route("GET", "/api/wh/returns", { cap: "wh.read" }, async ({ query }) => (await q(`SELECT r.*, a.display_name technician_name FROM wh_returns r JOIN accounts a ON a.id=r.technician_id ${query.status === "all" ? "" : "WHERE r.status='pending'"} ORDER BY r.id DESC LIMIT 200`)).map(r => ({ id: r.id, kind: r.kind, itemName: r.item_name, quantity: r.quantity, status: r.status, note: r.note, technicianName: r.technician_name, createdAt: r.created_at })));
  route("POST", "/api/wh/returns/:id/receive", { cap: "wh.write" }, async ({ params, body, user }) => {
    const id = intId(params.id); let r;
    await transaction(async () => {
      r = await one("SELECT * FROM wh_returns WHERE id=? FOR UPDATE", id); if (!r) throw notFound(); if (r.status !== "pending") throw new HttpError(409, "تمت معالجة الطلب");
      const n = body.qty != null ? Math.min(qty(body.qty), r.quantity) : r.quantity;
      if (r.kind === "custody") {
        const dec = await run("UPDATE custody SET quantity=quantity-?, updated_at=CURRENT_TIMESTAMP WHERE technician_id=? AND lower(item_name)=lower(?) AND quantity>=?", n, r.technician_id, r.item_name, n); if (!dec.changes) throw bad("رصيد عهدة الفني أقل من الكمية");
        const inc = await run("UPDATE wh_items SET quantity=quantity+?, updated_at=CURRENT_TIMESTAMP WHERE lower(name)=lower(?)", n, r.item_name); if (!inc.changes) throw bad("الصنف غير معرّف في المخزن");
        await run("INSERT INTO issue_logs (technician_id,item_name,quantity,returned_qty,actor_id,kind) VALUES (?,?,?,?,?,'custody_return')", r.technician_id, r.item_name, n, n, user.id);
      } else {
        let left = n; for (const w of await q("SELECT * FROM waste WHERE technician_id=? AND lower(item_name)=lower(?) AND quantity>returned_qty ORDER BY id FOR UPDATE", r.technician_id, r.item_name)) { if (left <= 0) break; const t = Math.min(left, w.quantity - w.returned_qty); await run("UPDATE waste SET returned_qty=returned_qty+? WHERE id=?", t, w.id); left -= t; }
        if (left > 0) throw bad("رصيد التالف لدى الفني أقل من الكمية");
      }
      await run("UPDATE wh_returns SET status='received', quantity=?, handled_by=?, handled_at=CURRENT_TIMESTAMP WHERE id=?", n, user.id, id);
      await audit(user, "return_received", "wh_return", id, `${r.item_name} × ${n} (${r.kind})`);
    });
    await notify(r.technician_id, "wh_return", "تم استلام تسليمك", `${r.item_name} — تم الاستلام وخُصم من رصيدك`);
    return { ok: true };
  });
  route("POST", "/api/wh/returns/:id/reject", { cap: "wh.write" }, async ({ params, body, user }) => {
    const id = intId(params.id), reason = need(body.reason, "السبب", 300), r = await one("SELECT * FROM wh_returns WHERE id=?", id); if (!r) throw notFound(); if (r.status !== "pending") throw new HttpError(409, "تمت معالجة الطلب");
    await run("UPDATE wh_returns SET status='rejected', note=?, handled_by=?, handled_at=CURRENT_TIMESTAMP WHERE id=?", reason, user.id, id); await notify(r.technician_id, "wh_return", "رُفض طلب التسليم", `${r.item_name}: ${reason}`); return { ok: true };
  });
  route("GET", "/api/me/notifications", {}, async ({ user, query }) => (await q("SELECT id,type,title,message,read_at,created_at FROM notifications WHERE recipient_id=? AND id>? ORDER BY id DESC LIMIT 40", user.id, Math.max(0, Math.floor(Number(query.after) || 0)))).map(n => ({ ...n, id: Number(n.id) })));
  route("POST", "/api/me/notifications/read", {}, async ({ user }) => { await run("UPDATE notifications SET read_at=CURRENT_TIMESTAMP WHERE recipient_id=? AND read_at IS NULL", user.id); return { ok: true }; });
}
