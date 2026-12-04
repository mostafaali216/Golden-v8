import { can, HttpError, bad, notFound, need, str, intId, num, money, monthRange, PRICE_KEYS, STATUS_LABELS } from "./util.js";
import PDFDocument from "pdfkit";
import { randomBytes } from "node:crypto";

/** الحسابات: الأسعار، المصروفات، الخزنة، السلف، الخصومات، المرتبات، التقارير */
export function registerFinance({ q, one, run, tx, route, loadPricing, setting }) {
  const audit = async (user, action, entity, entityId, details, amount = null) => await run("INSERT INTO audit (action,entity,entity_id,amount,details,actor_id) VALUES (?,?,?,?,?,?)", action, entity, entityId, amount, details, user.id);
  const amountOf = v => { const n = money(v); if (!(n > 0) || n > 100_000_000) throw bad("المبلغ غير صالح"); return n; };
  const notify = async (to, type, title, message) => await run("INSERT INTO notifications (recipient_id,type,title,message) VALUES (?,?,?,?)", to, type, title, message);

  route("GET", "/api/finance/pricing", { cap: "finance.read" }, async () => {
    const prices = await loadPricing(), currency = await setting("currency", "EGP");
    return { prices: Object.fromEntries(PRICE_KEYS.map(k => [k, prices[k] ?? 0])), currency, keys: PRICE_KEYS };
  });
  route("PUT", "/api/finance/pricing", { cap: "*" }, async ({ body, user }) => {
    const prices = body.prices || {};
    await tx(async () => {
      for (const k of PRICE_KEYS) if (prices[k] != null) {
        const v = money(prices[k]); if (v < 0 || v > 1_000_000) throw bad("سعر غير صالح");
        await run("INSERT INTO pricing (`key`,value) VALUES (?,?) ON DUPLICATE KEY UPDATE value=VALUES(value)", k, v);
      }
      if (body.currency) await run("INSERT INTO settings (`key`,value) VALUES ('currency',?) ON DUPLICATE KEY UPDATE value=VALUES(value)", String(body.currency).toUpperCase().slice(0, 12));
      await audit(user, "pricing_updated", "pricing", 1, "تحديث أسعار الزيارات");
    });
    return { ok: true };
  });

  /* المصروفات */
  route("GET", "/api/finance/expenses", { cap: "finance.read" }, async ({ query }) => {
    const { from, to } = monthRange(query.month);
    return (await q("SELECT e.*, a.display_name by_name FROM expenses e JOIN accounts a ON a.id=e.created_by WHERE DATE(e.created_at)>=? AND DATE(e.created_at)<? ORDER BY e.id DESC", from, to)).map(e => ({ id: e.id, title: e.title, amount: e.amount, category: e.category, notes: e.notes, by: e.by_name, createdAt: e.created_at }));
  });
  route("POST", "/api/finance/expenses", { cap: "finance.write" }, async ({ body, user }) => {
    const result = await run("INSERT INTO expenses (title,amount,category,notes,created_by) VALUES (?,?,?,?,?)", need(body.title, "البند", 180), amountOf(body.amount), str(body.category, 100) || "عام", str(body.notes, 500), user.id);
    const id = Number(result.lastInsertRowid ?? result.insertId); await audit(user, "expense_added", "expense", id, body.title, money(body.amount)); return { id };
  });
  route("DELETE", "/api/finance/expenses/:id", { cap: "*" }, async ({ params, user }) => {
    const id = intId(params.id), e = await one("SELECT * FROM expenses WHERE id=?", id); if (!e) throw notFound();
    await run("DELETE FROM expenses WHERE id=?", id); await audit(user, "expense_deleted", "expense", id, e.title, e.amount); return { ok: true };
  });

  /* الخزنة */
  route("GET", "/api/finance/cash", { cap: "finance.read" }, async ({ query }) => {
    const { from, to } = monthRange(query.month);
    return (await q("SELECT c.*, a.display_name by_name, u.display_name related_name FROM cash_tx c JOIN accounts a ON a.id=c.account_id LEFT JOIN accounts u ON u.id=c.related_user_id WHERE DATE(c.created_at)>=? AND DATE(c.created_at)<? ORDER BY c.id DESC", from, to)).map(c => ({ id: c.id, kind: c.kind, title: c.title, amount: c.amount, notes: c.notes, by: c.by_name, related: c.related_name, createdAt: c.created_at }));
  });
  route("POST", "/api/finance/cash", { cap: "finance.write" }, async ({ body, user }) => {
    if (!["income", "expense", "withdrawal", "advance"].includes(body.kind)) throw bad("نوع الحركة غير صالح");
    const rel = body.relatedUserId ? intId(body.relatedUserId) : null; if (body.kind === "advance" && !rel) throw bad("اختر الموظف صاحب السلفة");
    const result = await run("INSERT INTO cash_tx (kind,title,amount,notes,account_id,related_user_id) VALUES (?,?,?,?,?,?)", body.kind, need(body.title, "البيان", 180), amountOf(body.amount), str(body.notes, 500), user.id, rel);
    const id = Number(result.lastInsertRowid ?? result.insertId); await audit(user, "cash_added", "cash", id, `${body.kind}: ${body.title}`, money(body.amount)); return { id };
  });
  route("DELETE", "/api/finance/cash/:id", { cap: "*" }, async ({ params, user }) => {
    const id = intId(params.id), c = await one("SELECT * FROM cash_tx WHERE id=?", id); if (!c) throw notFound();
    await run("DELETE FROM cash_tx WHERE id=?", id); await audit(user, "cash_deleted", "cash", id, c.title, c.amount); return { ok: true };
  });

  /* السلف */
  route("GET", "/api/me/advances", { cap: "tech.self" }, async ({ user }) => await q("SELECT * FROM advances WHERE user_id=? ORDER BY id DESC LIMIT 30", user.id));
  route("POST", "/api/me/advances", { cap: "tech.self" }, async ({ body, user }) => {
    if (await one("SELECT 1 x FROM advances WHERE user_id=? AND status='pending'", user.id)) throw new HttpError(409, "لديك طلب سلفة قيد المراجعة بالفعل");
    const result = await run("INSERT INTO advances (user_id,amount,purpose,notes) VALUES (?,?,?,?)", user.id, amountOf(body.amount), need(body.purpose, "سبب السلفة", 300), str(body.notes, 500));
    for (const a of await q("SELECT id, role, perms FROM accounts WHERE disabled=0")) if (a.role !== "technician" && can(a, "finance.write")) await run("INSERT INTO notifications (recipient_id,type,title,message) VALUES (?,?,?,?)", a.id, "advance", "طلب سلفة جديد", `${user.display_name || "فني"} — ${amountOf(body.amount)}`);
    return { id: Number(result.lastInsertRowid ?? result.insertId) };
  });
  route("GET", "/api/finance/advances", { cap: "finance.read" }, async ({ query }) => (await q(`SELECT a.*, u.display_name user_name FROM advances a JOIN accounts u ON u.id=a.user_id ${query.status ? "WHERE a.status=?" : ""} ORDER BY a.id DESC LIMIT 200`, ...(query.status ? [query.status] : []))).map(a => ({ id: a.id, userId: a.user_id, userName: a.user_name, amount: a.amount, purpose: a.purpose, notes: a.notes, status: a.status, createdAt: a.created_at, reviewedAt: a.reviewed_at })));
  route("POST", "/api/finance/advances/:id/review", { cap: "finance.write" }, async ({ params, body, user }) => {
    const id = intId(params.id), a = await one("SELECT * FROM advances WHERE id=?", id); if (!a) throw notFound(); if (a.status !== "pending") throw new HttpError(409, "تمت مراجعة هذا الطلب");
    const ok = body.decision === "approve"; if (!ok && body.decision !== "reject") throw bad("القرار غير صالح");
    await tx(async () => {
      const claimed = await run("UPDATE advances SET status=?, reviewed_by=?, reviewed_at=NOW() WHERE id=? AND status='pending'", ok ? "approved" : "rejected", user.id, id);
      if (!claimed.changes) throw new HttpError(409, "تمت مراجعة هذا الطلب بالفعل");
      if (ok) await run("INSERT INTO cash_tx (kind,title,amount,account_id,related_user_id) VALUES ('advance',?,?,?,?)", `سلفة: ${a.purpose}`, a.amount, user.id, a.user_id);
      await audit(user, ok ? "advance_approved" : "advance_rejected", "advance", id, a.purpose, a.amount);
      await notify(a.user_id, "advance", ok ? "تمت الموافقة على سلفتك" : "تم رفض طلب السلفة", `${a.amount} — ${a.purpose}`);
    });
    return { ok: true };
  });

  /* الخصومات */
  route("GET", "/api/finance/deductions", { cap: "finance.read" }, async ({ query }) => {
    const { from, to } = monthRange(query.month);
    return (await q("SELECT d.*, t.display_name tech_name FROM deductions d JOIN accounts t ON t.id=d.technician_id WHERE DATE(d.created_at)>=? AND DATE(d.created_at)<? ORDER BY d.id DESC", from, to)).map(d => ({ id: d.id, technicianId: d.technician_id, technicianName: d.tech_name, amount: d.amount, reason: d.reason, createdAt: d.created_at }));
  });
  route("POST", "/api/finance/deductions", { cap: "finance.write" }, async ({ body, user }) => {
    const tid = intId(body.technicianId); if (!await one("SELECT 1 x FROM accounts WHERE id=? AND role<>'admin'", tid)) throw bad("اختر موظفًا");
    const amount = amountOf(body.amount), reason = need(body.reason, "سبب الخصم", 300);
    const id = await tx(async () => {
      const result = await run("INSERT INTO deductions (technician_id,amount,reason,created_by) VALUES (?,?,?,?)", tid, amount, reason, user.id);
      const insertedId = Number(result.lastInsertRowid ?? result.insertId);
      await notify(tid, "deduction", "تم تسجيل خصم", `${amount} — ${reason}`);
      await audit(user, "deduction_added", "deduction", insertedId, reason, amount);
      return insertedId;
    });
    return { id };
  });
  route("DELETE", "/api/finance/deductions/:id", { cap: "finance.write" }, async ({ params, user }) => {
    const id = intId(params.id), d = await one("SELECT * FROM deductions WHERE id=?", id); if (!d) throw notFound();
    await run("DELETE FROM deductions WHERE id=?", id); await audit(user, "deduction_deleted", "deduction", id, d.reason, d.amount); return { ok: true };
  });

  /* كشف المرتبات الشهري + الملخص */
  async function payroll(month) {
    const { from, to } = monthRange(month), accounts = await q("SELECT * FROM accounts WHERE role<>'admin' AND disabled=0 ORDER BY role, display_name"), rows = [];
    for (const a of accounts) {
      const v = await one(`SELECT SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END) completed, SUM(CASE WHEN status='needs_parts' THEN 1 ELSE 0 END) needs_parts, COALESCE(SUM(CASE WHEN status IN ('completed','needs_parts') THEN tech_price END),0) earned, COALESCE(SUM(CASE WHEN status='completed' THEN repeat_deduction END),0) repeat_ded, SUM(CASE WHEN status='completed' AND is_repeat=1 THEN 1 ELSE 0 END) repeats FROM visits WHERE technician_id=? AND DATE(submitted_at)>=? AND DATE(submitted_at)<?`, a.id, from, to);
      const ded = (await one("SELECT COALESCE(SUM(amount),0) n FROM deductions WHERE technician_id=? AND DATE(created_at)>=? AND DATE(created_at)<?", a.id, from, to)).n;
      const adv = (await one("SELECT COALESCE(SUM(amount),0) n FROM advances WHERE user_id=? AND status='approved' AND DATE(reviewed_at)>=? AND DATE(reviewed_at)<?", a.id, from, to)).n;
      const net = money(a.base_salary + v.earned - v.repeat_ded - ded - adv);
      rows.push({ id: a.id, name: a.display_name, role: a.role, baseSalary: a.base_salary, completed: v.completed, needsParts: v.needs_parts, repeats: v.repeats, earned: money(v.earned), repeatDeduction: money(v.repeat_ded), deductions: money(ded), advances: money(adv), net });
    }
    return rows;
  }
  route("GET", "/api/finance/payroll", { cap: "finance.read" }, async ({ query }) => ({ month: monthRange(query.month).month, rows: await payroll(query.month) }));
  const makePersonalStatement = async (query, user) => {
    if (user.role !== "technician") throw new HttpError(403, "الكشف الذاتي مخصص للفني المسجل فقط");
    const month = String(query.month || new Date().toISOString().slice(0, 7));
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw bad("اختر شهرًا صالحًا");
    const { from, to } = monthRange(month), account = await one("SELECT id,display_name,base_salary FROM accounts WHERE id=? AND role='technician'", user.id);
    if (!account) throw notFound("حساب الفني غير موجود");
    const visits = await q(`SELECT v.*,o.order_number,o.global_visit_number,o.customer_name,o.product_type,o.visit_type
      FROM visits v JOIN orders o ON o.id=v.order_id
      WHERE v.technician_id=? AND DATE(v.submitted_at)>=? AND DATE(v.submitted_at)<?
      ORDER BY v.submitted_at,v.id`, user.id, from, to);
    const deductions = await q("SELECT amount,reason,created_at FROM deductions WHERE technician_id=? AND DATE(created_at)>=? AND DATE(created_at)<? ORDER BY id", user.id, from, to);
    const advances = await q("SELECT amount,purpose,notes,reviewed_at FROM advances WHERE user_id=? AND status='approved' AND DATE(reviewed_at)>=? AND DATE(reviewed_at)<? ORDER BY reviewed_at,id", user.id, from, to);
    const eligible = visits.filter(v => ["completed", "needs_parts"].includes(v.status));
    const earned = money(eligible.reduce((sum, v) => sum + Number(v.tech_price || 0), 0));
    const repeatDeduction = money(eligible.filter(v => v.status === "completed").reduce((sum, v) => sum + Number(v.repeat_deduction || 0), 0));
    const deductionTotal = money(deductions.reduce((sum, d) => sum + Number(d.amount || 0), 0));
    const advanceTotal = money(advances.reduce((sum, a) => sum + Number(a.amount || 0), 0));
    return {
      month, technician: account.display_name, baseSalary: money(account.base_salary), currency: await setting("currency", "EGP"),
      visits: visits.map(v => ({ visitId: v.id, visitNumber: `GLD-${String(v.id).padStart(6, "0")}`, orderNumber: Number(v.order_number ?? v.order_id), globalVisitNumber: v.global_visit_number,
        date: v.submitted_at, customerName: v.customer_name, productType: v.product_type, visitType: v.visit_type, brand: v.brand, model: v.model, serialNumber: v.serial_number,
        report: v.report, status: v.status, statusLabel: STATUS_LABELS[v.status] || v.status, isRepeat: !!v.is_repeat, parts: v.parts_json ? JSON.parse(v.parts_json) : [],
        partsCost: money(v.parts_cost), earning: ["completed", "needs_parts"].includes(v.status) ? money(v.tech_price) : 0,
        repeatDeduction: v.status === "completed" ? money(v.repeat_deduction) : 0, paymentEligible: ["completed", "needs_parts"].includes(v.status),
      })),
      deductions: deductions.map(d => ({ amount: money(d.amount), reason: d.reason, date: d.created_at })),
      advances: advances.map(a => ({ amount: money(a.amount), purpose: a.purpose, notes: a.notes, date: a.reviewed_at })),
      earned, repeatDeduction, deductionTotal, advanceTotal,
      net: money(Number(account.base_salary || 0) + earned - repeatDeduction - deductionTotal - advanceTotal),
    };
  };
  route("GET", "/api/me/statement", { cap: "tech.self" }, async ({ query, user }) => makePersonalStatement(query, user));
  route("POST", "/api/me/statement/pdf", { cap: "tech.self", maxBody: 15_000_000 }, async ({ body, user, res }) => {
    if (user.role !== "technician") throw new HttpError(403, "الكشف الذاتي مخصص للفني المسجل فقط");
    const password = String(body.password || "");
    if (password.length < 8 || password.length > 128) throw bad("كلمة مرور PDF يجب أن تكون بين 8 و128 حرفًا");
    const statement = await makePersonalStatement({ month: body.month }, user);
    if (!Array.isArray(body.pages) || body.pages.length < 1 || body.pages.length > 40) throw bad("عدد صفحات PDF غير صالح");
    const pages=[]; let totalBytes=0;
    for (const encoded of body.pages) {
      if (typeof encoded !== "string" || encoded.length > 850_000) throw bad("حجم إحدى صفحات PDF أكبر من المسموح");
      const match=encoded.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/);
      if (!match) throw bad("بيانات إحدى صفحات PDF غير صالحة");
      const image=Buffer.from(match[1],"base64");
      if (image.length < 4 || image[0] !== 0xff || image[1] !== 0xd8 || image[2] !== 0xff) throw bad("صيغة صورة صفحة PDF غير صحيحة");
      totalBytes+=image.length; if (totalBytes>12*1024*1024) throw bad("حجم PDF أكبر من الحد المسموح"); pages.push(image);
    }
    const doc = new PDFDocument({ size: "A4", margin: 0, userPassword: password, ownerPassword: randomBytes(32).toString("base64url"), pdfVersion: "1.7ext3", permissions: { printing: "lowResolution", modifying: false, copying: false, annotating: false, fillingForms: false, contentAccessibility: false, documentAssembly: false } });
    const chunks = [];
    const finished = new Promise((resolve, reject) => { doc.on("data", c => chunks.push(c)); doc.on("end", resolve); doc.on("error", reject); });
    try {
      for (let i=0;i<pages.length;i++) { if (i) doc.addPage({ size:"A4", margin:0 }); doc.image(pages[i],0,0,{width:doc.page.width,height:doc.page.height}); }
      doc.end(); await finished;
    } catch { throw bad("تعذر إنشاء PDF: إحدى صور الصفحات تالفة"); }
    const pdf = Buffer.concat(chunks);
    res.writeHead(200, { "Content-Type": "application/pdf", "Content-Length": pdf.length, "Content-Disposition": `attachment; filename="golden-statement-${statement.month}.pdf"`, "Cache-Control": "private, no-store" });
    res.end(pdf); return res;
  });
  route("GET", "/api/finance/summary", { cap: "finance.read" }, async ({ query }) => {
    const { month, from, to } = monthRange(query.month), p = await payroll(month);
    const rev = await one("SELECT COALESCE(SUM(company_price),0) company, COALESCE(SUM(customer_charge),0) charges, COALESCE(SUM(parts_cost),0) parts FROM visits WHERE status IN ('completed','needs_parts') AND DATE(submitted_at)>=? AND DATE(submitted_at)<?", from, to);
    const cash = async k => (await one("SELECT COALESCE(SUM(amount),0) n FROM cash_tx WHERE kind=? AND DATE(created_at)>=? AND DATE(created_at)<?", k, from, to)).n;
    const exp = (await one("SELECT COALESCE(SUM(amount),0) n FROM expenses WHERE DATE(created_at)>=? AND DATE(created_at)<?", from, to)).n;
    const payrollCost = money(p.reduce((s, r) => s + r.baseSalary + r.earned - r.repeatDeduction - r.deductions, 0));
    const cashIncome = await cash("income"), cashExpense = await cash("expense"), income = money(cashIncome + rev.company + rev.charges), opex = money(exp + cashExpense), net = money(income - opex - payrollCost);
    const all = async k => (await one("SELECT COALESCE(SUM(amount),0) n FROM cash_tx WHERE kind=?", k)).n;
    const balance = money(await all("income") - await all("expense") - await all("withdrawal") - await all("advance") - (await one("SELECT COALESCE(SUM(amount),0) n FROM expenses")).n);
    return { month, currency: await setting("currency", "EGP"), companyRevenue: money(rev.company), customerCharges: money(rev.charges), cashIncome: money(cashIncome), income, expenses: opex, payrollCost, withdrawals: money(await cash("withdrawal")), advances: money(await cash("advance")), net, cashBalance: balance };
  });
  route("GET", "/api/finance/audit", { cap: "*" }, async ({ query }) => {
    const { from, to } = monthRange(query.month);
    return (await q("SELECT au.*, a.display_name actor FROM audit au LEFT JOIN accounts a ON a.id=au.actor_id WHERE DATE(au.created_at)>=? AND DATE(au.created_at)<? ORDER BY au.id DESC LIMIT 500", from, to)).map(r => ({ id: r.id, action: r.action, entity: r.entity, details: r.details, amount: r.amount, actor: r.actor, createdAt: r.created_at }));
  });

  /* التقارير: أداء الفنيين في فترة */
  route("GET", "/api/reports/technicians", { cap: "reports" }, async ({ query }) => {
    const from = /^\d{4}-\d{2}-\d{2}$/.test(query.from || "") ? query.from : new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10), to = /^\d{4}-\d{2}-\d{2}$/.test(query.to || "") ? query.to : new Date().toISOString().slice(0, 10);
    const rows = await q(`SELECT a.id, a.display_name name,
      SUM(CASE WHEN v.status='completed' THEN 1 ELSE 0 END) completed, SUM(CASE WHEN v.status='pending_followup' THEN 1 ELSE 0 END) pending, SUM(CASE WHEN v.status='not_completed' THEN 1 ELSE 0 END) not_completed,
      SUM(CASE WHEN v.status='needs_parts' THEN 1 ELSE 0 END) needs_parts, SUM(CASE WHEN v.status='postponed' THEN 1 ELSE 0 END) postponed, SUM(CASE WHEN v.status='cancelled' THEN 1 ELSE 0 END) cancelled,
      SUM(CASE WHEN v.is_repeat=1 THEN 1 ELSE 0 END) repeats, ROUND(AVG(v.customer_rating),2) rating, COALESCE(SUM(v.parts_cost),0) parts_cost
      FROM accounts a LEFT JOIN visits v ON v.technician_id=a.id AND DATE(v.submitted_at)>=? AND DATE(v.submitted_at)<=? WHERE a.role='technician' GROUP BY a.id ORDER BY completed DESC`, from, to);
    return { from, to, rows: rows.map(r => ({ id: r.id, name: r.name, completed: r.completed, pending: r.pending, notCompleted: r.not_completed, needsParts: r.needs_parts, postponed: r.postponed, cancelled: r.cancelled, repeats: r.repeats, rating: r.rating, partsCost: money(r.parts_cost) })) };
  });
}
