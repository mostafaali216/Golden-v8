import { bad, notFound, forbidden, intId, num, money, str, need, can, dateOnly } from "./util.js";

const STATUSES = ["draft", "sent", "approved", "rejected", "cancelled"];
const KINDS = ["service", "part", "fault"];
/** الدفعة 2: قائمة الأسعار، عروض الأسعار والفواتير، التحصيل، تسوية الشركة الأم */
export function registerBatch2({ q, one, run, route }) {
  const audit = (user, action, entity, id, details, amount = null) => run("INSERT INTO audit (action,entity,entity_id,amount,details,actor_id) VALUES (?,?,?,?,?,?)", action, entity, id, amount, String(details).slice(0, 250), user.id);
  const insId = r => r.insertId ?? r.lastInsertRowid ?? r.id;
  const amountOf = v => { const n = money(v); if (!(n > 0) || n > 100_000_000) throw bad("المبلغ غير صالح"); return n; };

  /* ───── قائمة الأسعار ───── */
  const itemOut = r => ({ id: r.id, name: r.name, kind: r.kind, deviceKey: r.device_key, brand: r.brand, price: Number(r.price), active: !!r.active });
  route("GET", "/api/price-items", {}, async ({ user }) => { if (user.role === "partner") throw forbidden(); return { items: (await q("SELECT * FROM price_items WHERE active=1 ORDER BY kind, name")).map(itemOut) }; });
  const itemFields = b => ({ name: need(b.name, "الاسم", 200), kind: KINDS.includes(b.kind) ? b.kind : "service", device: str(b.deviceKey, 120) || "", brand: str(b.brand, 120) || "", price: money(b.price) });
  route("POST", "/api/price-items", { cap: "finance.write" }, async ({ body, user }) => { const f = itemFields(body); if (f.price < 0) throw bad("السعر غير صالح"); const r = await run("INSERT INTO price_items (name,kind,device_key,brand,price) VALUES (?,?,?,?,?)", f.name, f.kind, f.device, f.brand, f.price); await audit(user, "price_item", "price", insId(r), f.name, f.price); return { id: insId(r) }; });
  route("PUT", "/api/price-items/:id", { cap: "finance.write" }, async ({ params, body }) => { const id = intId(params.id), f = itemFields(body); if (!await one("SELECT 1 x FROM price_items WHERE id=?", id)) throw notFound(); await run("UPDATE price_items SET name=?,kind=?,device_key=?,brand=?,price=? WHERE id=?", f.name, f.kind, f.device, f.brand, f.price, id); return { ok: true }; });
  route("DELETE", "/api/price-items/:id", { cap: "finance.write" }, async ({ params }) => { await run("UPDATE price_items SET active=0 WHERE id=?", intId(params.id)); return { ok: true }; });

  /* ───── عروض الأسعار والفواتير ───── */
  const cleanItems = raw => {
    if (!Array.isArray(raw) || !raw.length || raw.length > 60) throw bad("أضف بندًا واحدًا على الأقل");
    return raw.map(i => { const name = need(i.name, "اسم البند", 200), qty = Math.max(1, Math.min(999, Math.trunc(num(i.qty, 1)))), price = money(i.price); if (price < 0 || price > 10_000_000) throw bad("سعر غير صالح"); return { name, qty, price }; });
  };
  const sumOf = (items, discount) => Math.max(0, money(items.reduce((s, i) => s + i.qty * i.price, 0) - discount));
  async function nextNumber(type) {
    const y = new Date().getFullYear(), pre = `${type === "quote" ? "Q" : "INV"}-${y}-`;
    const n = (await one("SELECT COUNT(*) n FROM documents WHERE number LIKE ?", pre + "%")).n;
    return pre + String(Number(n) + 1).padStart(4, "0");
  }
  const docOut = (d, full) => ({ id: d.id, type: d.doc_type, number: d.number, orderId: d.order_id, customerName: d.customer_name, phone: d.phone, items: JSON.parse(d.items_json || "[]"), discount: Number(d.discount), total: Number(d.total), paid: Number(d.paid), remaining: Math.max(0, money(Number(d.total) - Number(d.paid))), status: d.status, notes: d.notes, fromQuote: d.from_quote, createdAt: d.created_at, approvedAt: d.approved_at, createdBy: d.creator, ...(full ? { signature: d.signature } : { signed: !!d.signature }) });
  const SEL = "SELECT d.*, a.display_name creator FROM documents d LEFT JOIN accounts a ON a.id=d.created_by";
  async function authorize(user, orderId) { // الفني يتعامل فقط مع بلاغاته
    if (user.role === "partner") throw forbidden();
    if (user.role !== "technician") { if (!can(user, "orders.read") && !can(user, "finance.read")) throw forbidden(); return; }
    if (orderId) { const o = await one("SELECT assigned_to FROM orders WHERE id=?", orderId); if (!o || o.assigned_to !== user.id) throw forbidden("هذا البلاغ ليس مسندًا إليك"); }
  }
  route("POST", "/api/documents", {}, async ({ body, user }) => {
    const type = body.docType === "invoice" ? "invoice" : "quote", orderId = body.orderId ? intId(body.orderId) : null;
    await authorize(user, orderId); if (!orderId && user.role === "technician") throw bad("اختر البلاغ");
    if (type === "invoice" && user.role === "technician") throw forbidden("الفواتير الرسمية من الإدارة");
    let name = str(body.customerName, 200), phone = str(body.phone, 40);
    if (orderId) { const o = await one("SELECT customer_name, phone1 FROM orders WHERE id=?", orderId); if (!o) throw notFound("البلاغ غير موجود"); name ||= o.customer_name; phone ||= o.phone1; }
    name = need(name, "اسم العميل", 200); const items = cleanItems(body.items), discount = Math.max(0, money(body.discount)), total = sumOf(items, discount);
    for (let k = 0; k < 4; k++) {
      try { const r = await run("INSERT INTO documents (doc_type,number,order_id,customer_name,phone,items_json,discount,total,status,notes,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)", type, await nextNumber(type), orderId, name, phone, JSON.stringify(items), discount, total, type === "invoice" ? "sent" : "draft", str(body.notes, 1000), user.id); await audit(user, "doc_created", "document", insId(r), type, total); return { id: insId(r) }; }
      catch (e) { if (k === 3 || !/UNIQUE|Duplicate/i.test(String(e.message))) throw e; }
    }
  });
  route("GET", "/api/documents", {}, async ({ query, user }) => {
    await authorize(user, null).catch(e => { if (user.role !== "technician") throw e; });
    const where = [], p = [];
    if (user.role === "technician") { where.push("d.order_id IN (SELECT id FROM orders WHERE assigned_to=?)"); p.push(user.id); }
    if (["quote", "invoice"].includes(query.type)) { where.push("d.doc_type=?"); p.push(query.type); }
    if (STATUSES.includes(query.status)) { where.push("d.status=?"); p.push(query.status); }
    if (query.unpaid === "1") where.push("d.doc_type='invoice' AND d.paid < d.total AND d.status<>'cancelled'");
    if (query.orderId) { where.push("d.order_id=?"); p.push(intId(query.orderId)); }
    const term = str(query.q, 60); if (term) { where.push("(d.number LIKE ? OR d.customer_name LIKE ? OR d.phone LIKE ?)"); p.push(...Array(3).fill(`%${term}%`)); }
    return { documents: (await q(`${SEL} ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY d.id DESC LIMIT 200`, ...p)).map(d => docOut(d)) };
  });
  async function load(id, user) {
    const d = await one(`${SEL} WHERE d.id=?`, id); if (!d) throw notFound();
    if (user.role === "technician") { const o = d.order_id && await one("SELECT assigned_to FROM orders WHERE id=?", d.order_id); if (!o || o.assigned_to !== user.id) throw forbidden(); } else await authorize(user, null);
    return d;
  }
  route("GET", "/api/documents/:id", {}, async ({ params, user }) => {
    const d = await load(intId(params.id), user);
    return { ...docOut(d, true), payments: (await q("SELECT p.id, p.amount, p.method, p.note, p.created_at createdAt, a.display_name byName FROM doc_payments p JOIN accounts a ON a.id=p.by_id WHERE p.doc_id=? ORDER BY p.id", d.id)).map(x => ({ ...x, amount: Number(x.amount) })) };
  });
  route("POST", "/api/documents/:id/status", { maxBody: 6e6 }, async ({ params, body, user }) => {
    const d = await load(intId(params.id), user), st = String(body.status);
    if (!STATUSES.includes(st) || st === "draft") throw bad("حالة غير صالحة");
    if (d.doc_type !== "quote" && st !== "cancelled") throw bad("الفواتير لا تغيّر حالتها هنا");
    if (user.role === "technician" && !["sent", "approved", "rejected"].includes(st)) throw forbidden();
    let sig = null; if (st === "approved") { sig = String(body.signature || ""); if (sig && (!/^data:image\/(png|jpeg);base64,/.test(sig) || sig.length > 4_000_000)) throw bad("توقيع غير صالح"); }
    await run("UPDATE documents SET status=?, signature=COALESCE(?,signature), approved_at=CASE WHEN ?='approved' THEN CURRENT_TIMESTAMP ELSE approved_at END WHERE id=?", st, sig || null, st, d.id);
    await audit(user, "doc_status", "document", d.id, `${d.number} → ${st}`); return { ok: true };
  });
  route("POST", "/api/documents/:id/convert", { cap: "finance.write" }, async ({ params, user }) => {
    const d = await one("SELECT * FROM documents WHERE id=? AND doc_type='quote'", intId(params.id)); if (!d) throw notFound();
    if (d.status !== "approved") throw bad("اعتمد عرض السعر أولًا"); if (await one("SELECT 1 x FROM documents WHERE from_quote=?", d.id)) throw bad("تم إصدار فاتورة لهذا العرض مسبقًا");
    for (let k = 0; k < 4; k++) {
      try { const r = await run("INSERT INTO documents (doc_type,number,order_id,customer_name,phone,items_json,discount,total,status,notes,signature,from_quote,created_by) VALUES ('invoice',?,?,?,?,?,?,?,'sent',?,?,?,?)", await nextNumber("invoice"), d.order_id, d.customer_name, d.phone, d.items_json, d.discount, d.total, d.notes, d.signature, d.id, user.id); await audit(user, "doc_invoiced", "document", insId(r), d.number, Number(d.total)); return { id: insId(r) }; }
      catch (e) { if (k === 3 || !/UNIQUE|Duplicate/i.test(String(e.message))) throw e; }
    }
  });
  route("POST", "/api/documents/:id/payments", { cap: "finance.write" }, async ({ params, body, user }) => {
    const d = await one("SELECT * FROM documents WHERE id=? AND doc_type='invoice'", intId(params.id)); if (!d) throw notFound();
    if (d.status === "cancelled") throw bad("الفاتورة ملغاة"); const amt = amountOf(body.amount), left = money(Number(d.total) - Number(d.paid));
    if (amt > left + 0.001) throw bad(`المتبقي ${left} فقط`);
    await run("INSERT INTO doc_payments (doc_id,amount,method,note,by_id) VALUES (?,?,?,?,?)", d.id, amt, ["cash", "card", "transfer", "wallet"].includes(body.method) ? body.method : "cash", str(body.note, 300), user.id);
    await run("UPDATE documents SET paid=paid+?, status=CASE WHEN paid+?>=total THEN 'approved' ELSE status END WHERE id=?", amt, amt, d.id);
    await audit(user, "doc_payment", "document", d.id, d.number, amt); return { ok: true };
  });

  /* ───── التحصيل: ما حصّله الفنيون وما سلّموه ───── */
  route("GET", "/api/finance/collections", { cap: "finance.read" }, async ({ query }) => {
    const from = dateOnly(query.from) || "1970-01-01", to = dateOnly(query.to) || "2999-12-31";
    const techs = await q("SELECT id, display_name name FROM accounts WHERE role='technician' AND disabled=0 ORDER BY display_name");
    const coll = await q("SELECT technician_id id, COALESCE(SUM(customer_charge),0) s, COUNT(*) n FROM visits WHERE customer_charge>0 AND DATE(submitted_at) BETWEEN ? AND ? GROUP BY technician_id", from, to);
    const hand = await q("SELECT technician_id id, COALESCE(SUM(amount),0) s FROM tech_handovers WHERE DATE(created_at) BETWEEN ? AND ? GROUP BY technician_id", from, to);
    const rec = await one("SELECT COALESCE(SUM(total-paid),0) s, COUNT(*) n FROM documents WHERE doc_type='invoice' AND status<>'cancelled' AND paid<total");
    const rows = techs.map(t => { const c = Number(coll.find(x => x.id === t.id)?.s || 0), h = Number(hand.find(x => x.id === t.id)?.s || 0); return { id: t.id, name: t.name, visits: Number(coll.find(x => x.id === t.id)?.n || 0), collected: c, handedOver: h, outstanding: money(c - h) }; });
    return { rows, receivables: { amount: Number(rec.s), count: Number(rec.n) }, handovers: (await q("SELECT h.id, h.amount, h.note, h.created_at createdAt, t.display_name tech, u.display_name byName FROM tech_handovers h JOIN accounts t ON t.id=h.technician_id JOIN accounts u ON u.id=h.by_id ORDER BY h.id DESC LIMIT 40")).map(x => ({ ...x, amount: Number(x.amount) })) };
  });
  route("POST", "/api/finance/collections/handover", { cap: "finance.write" }, async ({ body, user }) => {
    const tid = intId(body.technicianId), amt = amountOf(body.amount); if (!await one("SELECT 1 x FROM accounts WHERE id=? AND role='technician'", tid)) throw notFound("الفني غير موجود");
    await run("INSERT INTO tech_handovers (technician_id,amount,note,by_id) VALUES (?,?,?,?)", tid, amt, str(body.note, 300), user.id);
    await run("INSERT INTO notifications (recipient_id,type,title,message) VALUES (?,?,?,?)", tid, "finance", "استلام نقدية", `تم استلام ${amt} منك`);
    await audit(user, "tech_handover", "account", tid, "استلام نقدية من فني", amt); return { ok: true };
  });

  /* ───── كشف حساب الشركة الأم (حسب الماركة) ───── */
  route("GET", "/api/finance/company-statement", { cap: "finance.read" }, async ({ query }) => {
    const from = dateOnly(query.from) || new Date().toISOString().slice(0, 8) + "01", to = dateOnly(query.to) || new Date().toISOString().slice(0, 10);
    const rows = await q("SELECT COALESCE(NULLIF(v.brand,''),'بدون ماركة') brand, COUNT(*) visits, COALESCE(SUM(v.company_price),0) due, COALESCE(SUM(v.parts_cost),0) parts FROM visits v WHERE v.status='completed' AND v.company_price>0 AND DATE(v.submitted_at) BETWEEN ? AND ? GROUP BY brand ORDER BY due DESC", from, to);
    const sets = await q("SELECT * FROM company_settlements WHERE period_from>=? AND period_to<=? ORDER BY id DESC", from, to);
    return { from, to, rows: rows.map(r => { const rc = sets.filter(s => (s.brand || "بدون ماركة") === r.brand).reduce((a, s) => a + Number(s.received), 0); return { brand: r.brand, visits: Number(r.visits), due: Number(r.due), parts: Number(r.parts), received: rc, remaining: money(Number(r.due) - rc) }; }), settlements: sets.map(s => ({ id: s.id, brand: s.brand, from: String(s.period_from).slice(0, 10), to: String(s.period_to).slice(0, 10), due: Number(s.due), received: Number(s.received), note: s.note })) };
  });
  route("POST", "/api/finance/company-settlements", { cap: "finance.write" }, async ({ body, user }) => {
    const from = dateOnly(body.from), to = dateOnly(body.to); if (!from || !to) throw bad("حدد الفترة");
    const received = amountOf(body.received), brand = str(body.brand, 120) || "";
    await run("INSERT INTO company_settlements (brand,period_from,period_to,due,received,note,by_id) VALUES (?,?,?,?,?,?,?)", brand, from, to, money(body.due), received, str(body.note, 300), user.id);
    await audit(user, "company_settlement", "finance", 0, `${brand || "كل الماركات"} ${from}→${to}`, received); return { ok: true };
  });
}
