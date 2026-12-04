import { randomBytes } from "node:crypto";
import { bad, notFound, forbidden, intId, num, str, need, can, DEFAULT_APPLIANCES } from "./util.js";

const FILE_OK = /^(application\/pdf|image\/(png|jpe?g|webp)|video\/(mp4|webm|quicktime))$/;
const LEAVE_TYPES = { sick: "مرضي", regular: "اعتيادي", casual: "عارضة", mission: "مأمورية خارجية" };
const day = v => { const s = String(v || "").slice(0, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || isNaN(Date.parse(s))) throw bad("تاريخ غير صالح"); return s; };
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;
const addMonths = (d, m) => { const x = new Date(d + "T00:00:00Z"); const day0 = x.getUTCDate(); x.setUTCMonth(x.getUTCMonth() + m); if (x.getUTCDate() !== day0) x.setUTCDate(0); return x.toISOString().slice(0, 10); };

/** الدفعة 1: الضمان، مكتبة الأعطال، الإجازات والمأموريات، تحويل العهدة */
export function registerBatch1({ q, one, run, route, putObject, getObject, setting }) {
  const audit = (user, action, entity, id, details) => run("INSERT INTO audit (action,entity,entity_id,amount,details,actor_id) VALUES (?,?,?,?,?,?)", action, entity, id, null, String(details).slice(0, 250), user.id);
  const notify = (to, type, title, msg) => run("INSERT INTO notifications (recipient_id,type,title,message) VALUES (?,?,?,?)", to, type, title, String(msg).slice(0, 250));
  const setSetting = async (k, v) => { if (await one("SELECT 1 x FROM settings WHERE `key`=?", k)) await run("UPDATE settings SET value=? WHERE `key`=?", String(v), k); else await run("INSERT INTO settings (`key`,value) VALUES (?,?)", k, String(v)); };
  const norm = v => String(v || "").trim().toLowerCase();

  /* ───── الضمان ───── */
  async function warrantyFor({ brand, device, installDate, purchaseDate }) {
    const b = norm(brand), dv = norm(device);
    if (!b) return { status: "unknown", label: "غير محدد" };
    const rules = await q("SELECT brand, device_key, months FROM warranty_rules");
    const rule = rules.find(r => norm(r.brand) === b && norm(r.device_key) === dv) || rules.find(r => norm(r.brand) === b && r.device_key === "*");
    if (!rule) return { status: "unknown", label: "لا توجد سياسة ضمان" };
    const bs = (await q("SELECT brand, basis FROM warranty_basis")).find(r => norm(r.brand) === b);
    const basis = bs?.basis === "purchase" ? "purchase" : "install";
    const start = basis === "purchase" ? purchaseDate : installDate;
    if (!start) return { status: "unknown", label: basis === "purchase" ? "تاريخ الشراء غير مسجل" : "تاريخ التركيب غير مسجل", months: rule.months, basis };
    const s = String(start).slice(0, 10), until = addMonths(s, Number(rule.months)), today = new Date().toISOString().slice(0, 10);
    const inW = today <= until;
    return { status: inW ? "in" : "out", label: inW ? "تحت الضمان" : "خارج الضمان", until, months: Number(rule.months), basis };
  }
  route("GET", "/api/warranty/check", { cap: "catalog.read" }, async ({ query }) => warrantyFor({ brand: query.brand, device: query.device, installDate: query.installDate, purchaseDate: query.purchaseDate }));
  route("GET", "/api/warranty/rules", { cap: "catalog.read" }, async () => ({
    rules: await q("SELECT id, brand, device_key deviceKey, months FROM warranty_rules ORDER BY brand, device_key"),
    basis: await q("SELECT brand, basis FROM warranty_basis ORDER BY brand"),
  }));
  route("PUT", "/api/warranty/rules", { cap: "*" }, async ({ body, user }) => {
    const brand = need(body.brand, "الماركة", 120), device = need(body.deviceKey, "نوع الجهاز", 120), months = Math.trunc(num(body.months, -1));
    if (months < 0 || months > 240) throw bad("مدة الضمان بالشهور (0–240)");
    if (await one("SELECT 1 x FROM warranty_rules WHERE brand=? AND device_key=?", brand, device)) await run("UPDATE warranty_rules SET months=? WHERE brand=? AND device_key=?", months, brand, device);
    else await run("INSERT INTO warranty_rules (brand,device_key,months) VALUES (?,?,?)", brand, device, months);
    await audit(user, "warranty_rule", "warranty", 0, `${brand}/${device}: ${months}`); return { ok: true };
  });
  route("DELETE", "/api/warranty/rules/:id", { cap: "*" }, async ({ params }) => { await run("DELETE FROM warranty_rules WHERE id=?", intId(params.id)); return { ok: true }; });
  route("PUT", "/api/warranty/basis", { cap: "*" }, async ({ body }) => {
    const brand = need(body.brand, "الماركة", 120), basis = body.basis === "purchase" ? "purchase" : "install";
    if (await one("SELECT 1 x FROM warranty_basis WHERE brand=?", brand)) await run("UPDATE warranty_basis SET basis=? WHERE brand=?", basis, brand); else await run("INSERT INTO warranty_basis (brand,basis) VALUES (?,?)", brand, basis);
    return { ok: true };
  });

  /* ───── مكتبة الأعطال والحلول ───── */
  const kbOut = async rows => {
    if (!rows.length) return [];
    const files = await q(`SELECT id, kb_id, name, mime, size FROM kb_files WHERE kb_id IN (${rows.map(() => "?").join(",")}) ORDER BY id`, ...rows.map(r => r.id));
    return rows.map(r => ({ id: r.id, brand: r.brand, model: r.model, deviceKey: r.device_key, fault: r.fault, code: r.code, title: r.title, body: r.body, files: files.filter(f => f.kb_id === r.id).map(f => ({ id: f.id, name: f.name, mime: f.mime, size: f.size })) }));
  };
  route("GET", "/api/kb", { cap: "kb.read" }, async ({ query }) => {
    const where = [], p = [];
    for (const [k, c] of [["brand", "brand"], ["model", "model"], ["device", "device_key"], ["fault", "fault"], ["code", "code"]]) {
      const v = str(query[k], 120); if (v) { where.push(`(${c}='' OR LOWER(${c})=?)`); p.push(v.toLowerCase()); }
    }
    const term = str(query.q, 60); if (term) { where.push("(title LIKE ? OR body LIKE ? OR code LIKE ? OR fault LIKE ?)"); p.push(...Array(4).fill(`%${term}%`)); }
    const rows = await q(`SELECT * FROM kb_items ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY (model<>'') DESC, (fault<>'') DESC, id DESC LIMIT 60`, ...p);
    return { items: await kbOut(rows) };
  });
  const kbFields = b => ({ brand: str(b.brand, 120) || "", model: str(b.model, 120) || "", device: str(b.deviceKey, 120) || "", fault: str(b.fault, 200) || "", code: str(b.code, 80) || "", title: need(b.title, "العنوان", 200), body: str(b.body, 8000) });
  route("POST", "/api/kb", { cap: "kb.manage" }, async ({ body, user }) => {
    const f = kbFields(body);
    const r = await run("INSERT INTO kb_items (brand,model,device_key,fault,code,title,body,created_by) VALUES (?,?,?,?,?,?,?,?)", f.brand, f.model, f.device, f.fault, f.code, f.title, f.body, user.id);
    return { id: r.insertId ?? r.lastInsertRowid ?? r.id };
  });
  route("PUT", "/api/kb/:id", { cap: "kb.manage" }, async ({ params, body }) => {
    const id = intId(params.id); if (!await one("SELECT 1 x FROM kb_items WHERE id=?", id)) throw notFound(); const f = kbFields(body);
    await run("UPDATE kb_items SET brand=?,model=?,device_key=?,fault=?,code=?,title=?,body=? WHERE id=?", f.brand, f.model, f.device, f.fault, f.code, f.title, f.body, id); return { ok: true };
  });
  route("DELETE", "/api/kb/:id", { cap: "kb.manage" }, async ({ params }) => { const id = intId(params.id); await run("DELETE FROM kb_files WHERE kb_id=?", id); await run("DELETE FROM kb_items WHERE id=?", id); return { ok: true }; });
  route("POST", "/api/kb/:id/files", { cap: "kb.manage", maxBody: 45e6 }, async ({ params, body }) => {
    const id = intId(params.id); if (!await one("SELECT 1 x FROM kb_items WHERE id=?", id)) throw notFound();
    const m = String(body.dataBase64 || "").match(/^data:([^;]+);base64,(.+)$/s); if (!m || !FILE_OK.test(m[1])) throw bad("المسموح: PDF أو صورة أو فيديو");
    const buf = Buffer.from(m[2], "base64"); if (buf.length < 50 || buf.length > 30e6) throw bad("الحجم غير مقبول (حتى 30MB)");
    if ((await one("SELECT COUNT(*) n FROM kb_files WHERE kb_id=?", id)).n >= 12) throw bad("حد أقصى 12 ملف للعنصر");
    const key = `kb/${randomBytes(24).toString("hex")}`; await putObject(key, buf, m[1]);
    await run("INSERT INTO kb_files (kb_id,name,mime,path,size) VALUES (?,?,?,?,?)", id, need(body.name || "ملف", "الاسم", 200), m[1], key, buf.length); return { ok: true };
  });
  route("DELETE", "/api/kb/files/:id", { cap: "kb.manage" }, async ({ params }) => { await run("DELETE FROM kb_files WHERE id=?", intId(params.id)); return { ok: true }; });
  route("GET", "/api/kb/files/:id", { cap: "kb.read" }, async ({ params, res }) => {
    const f = await one("SELECT * FROM kb_files WHERE id=?", intId(params.id)); if (!f) throw notFound();
    const bytes = await getObject(f.path); if (!bytes) throw notFound();
    res.writeHead(200, { "Content-Type": f.mime, "Content-Length": bytes.byteLength, "Cache-Control": "private, max-age=600" }); res.end(bytes); return res;
  });

  /* ───── الإجازات والمأموريات ───── */
  const balances = async id => { const r = await q("SELECT type, days FROM leave_balances WHERE account_id=?", id); return Object.fromEntries(["sick", "regular", "casual"].map(t => [t, Number(r.find(x => x.type === t)?.days || 0)])); };
  const reqOut = r => ({ id: r.id, accountId: r.account_id, name: r.name, type: r.type, typeLabel: LEAVE_TYPES[r.type], from: String(r.date_from).slice(0, 10), to: String(r.date_to).slice(0, 10), days: Number(r.days), reason: r.reason, status: r.status, decidedBy: r.decider, decisionNote: r.decision_note, deduction: Number(r.deduction || 0), createdAt: r.created_at });
  const SEL = "SELECT r.*, a.display_name name, d.display_name decider FROM leave_requests r JOIN accounts a ON a.id=r.account_id LEFT JOIN accounts d ON d.id=r.decided_by";
  route("GET", "/api/leaves/policy", {}, async () => ({ sickDeductionPct: num(await setting("leave.sickDeductionPct", "0"), 0), types: LEAVE_TYPES }));
  route("PUT", "/api/leaves/policy", { cap: "*" }, async ({ body }) => { const p = num(body.sickDeductionPct, -1); if (p < 0 || p > 100) throw bad("النسبة من 0 إلى 100"); await setSetting("leave.sickDeductionPct", p); return { ok: true }; });
  route("GET", "/api/me/leaves", {}, async ({ user }) => ({ balances: await balances(user.id), requests: (await q(`${SEL} WHERE r.account_id=? ORDER BY r.id DESC LIMIT 60`, user.id)).map(reqOut) }));
  route("POST", "/api/me/leaves", {}, async ({ body, user }) => {
    const type = String(body.type); if (!LEAVE_TYPES[type]) throw bad("نوع غير صالح");
    const from = day(body.from), to = day(body.to || body.from); if (to < from) throw bad("تاريخ النهاية قبل البداية");
    const days = daysBetween(from, to); if (days > 60) throw bad("المدة طويلة جدًا");
    if (type !== "mission") { const bal = (await balances(user.id))[type]; if (days > bal) throw bad(`رصيدك من ${LEAVE_TYPES[type]} ${bal} يوم فقط`); }
    if (await one("SELECT 1 x FROM leave_requests WHERE account_id=? AND status IN ('pending','approved') AND date_from<=? AND date_to>=?", user.id, to, from)) throw bad("لديك طلب آخر في نفس الفترة");
    const r = await run("INSERT INTO leave_requests (account_id,type,date_from,date_to,days,reason) VALUES (?,?,?,?,?,?)", user.id, type, from, to, days, str(body.reason, 500));
    const approvers = await q("SELECT id, role, perms FROM accounts WHERE disabled=0 AND id<>?", user.id);
    for (const a of approvers) if (a.role !== "technician" && can(a, "leave.approve")) await notify(a.id, "leave", "طلب جديد", `${user.display_name || "موظف"} — ${LEAVE_TYPES[type]} ${days} يوم`);
    return { id: r.insertId ?? r.lastInsertRowid ?? r.id };
  });
  route("POST", "/api/me/leaves/:id/cancel", {}, async ({ params, user }) => {
    const r = await one("SELECT * FROM leave_requests WHERE id=? AND account_id=?", intId(params.id), user.id); if (!r) throw notFound();
    if (r.status !== "pending") throw bad("لا يمكن إلغاء طلب تم البت فيه"); await run("UPDATE leave_requests SET status='cancelled' WHERE id=?", r.id); return { ok: true };
  });
  route("GET", "/api/leaves", { cap: "leave.approve" }, async ({ query }) => {
    const st = ["pending", "approved", "rejected", "cancelled"].includes(query.status) ? query.status : null;
    const rows = (await q(`${SEL} ${st ? "WHERE r.status=?" : ""} ORDER BY r.id DESC LIMIT 200`, ...(st ? [st] : []))).map(reqOut), cache = {};
    for (const r of rows) if (r.status === "pending") { cache[r.accountId] ||= await balances(r.accountId); r.balance = r.type === "mission" ? null : cache[r.accountId][r.type]; r.balances = cache[r.accountId]; }
    return { requests: rows };
  });
  route("POST", "/api/leaves/:id/decide", { cap: "leave.approve" }, async ({ params, body, user }) => {
    const r = await one("SELECT * FROM leave_requests WHERE id=?", intId(params.id)); if (!r) throw notFound();
    if (r.status !== "pending") throw bad("تم البت في الطلب مسبقًا"); if (r.account_id === user.id) throw forbidden("لا يمكنك اعتماد طلبك بنفسك");
    const ok = body.approve === true; let deduction = 0, note = str(body.note, 300) || "";
    if (ok && body.days != null) {   // اعتماد عدد أيام أقل من المطلوب (مثلًا طلب يومين ويُعتمد يوم)
      const d = Math.floor(num(body.days, NaN)); if (!Number.isFinite(d) || d < 1 || d > Number(r.days)) throw bad(`الأيام المعتمدة من 1 إلى ${r.days}`);
      if (d < Number(r.days)) { const to = new Date(Date.parse(String(r.date_from).slice(0, 10) + "T00:00:00Z") + (d - 1) * 864e5).toISOString().slice(0, 10); note = `${note ? note + " — " : ""}تم اعتماد ${d} من ${r.days} يوم`.slice(0, 300); await run("UPDATE leave_requests SET days=?, date_to=? WHERE id=?", d, to, r.id); r.days = d; }
    }
    if (ok && r.type !== "mission") {
      const bal = (await balances(r.account_id))[r.type]; if (Number(r.days) > bal) throw bad(`الرصيد غير كافٍ (${bal} يوم)`);
      await run("UPDATE leave_balances SET days=days-? WHERE account_id=? AND type=?", r.days, r.account_id, r.type);
      const pct = r.type === "sick" ? num(await setting("leave.sickDeductionPct", "0"), 0) : 0;
      const sal = Number((await one("SELECT base_salary s FROM accounts WHERE id=?", r.account_id))?.s || 0);
      if (pct > 0 && sal > 0) {
        deduction = Math.round(sal / 30 * Number(r.days) * pct) / 100;
        if (deduction > 0) await run("INSERT INTO deductions (technician_id,amount,reason,created_by) VALUES (?,?,?,?)", r.account_id, deduction, `خصم إجازة مرضي ${r.days} يوم (${pct}%)`, user.id);
      }
    }
    await run("UPDATE leave_requests SET status=?, decided_by=?, decided_at=CURRENT_TIMESTAMP, decision_note=?, deduction=? WHERE id=?", ok ? "approved" : "rejected", user.id, note, deduction, r.id);
    await notify(r.account_id, "leave", ok ? "تم اعتماد طلبك" : "تم رفض طلبك", `${LEAVE_TYPES[r.type]} ${r.days} يوم${note ? " — " + note.slice(0, 80) : ""}`);
    await audit(user, ok ? "leave_approved" : "leave_rejected", "leave", r.id, `${LEAVE_TYPES[r.type]} ${r.days}`); return { ok: true, deduction };
  });
  route("GET", "/api/leaves/balances", { cap: "leave.approve" }, async () => {
    const people = await q("SELECT id, display_name name, role FROM accounts WHERE disabled=0 AND role<>'partner' ORDER BY display_name");
    const rows = await q("SELECT account_id, type, days FROM leave_balances");
    return { people: people.map(p => ({ ...p, balances: Object.fromEntries(["sick", "regular", "casual"].map(t => [t, Number(rows.find(r => r.account_id === p.id && r.type === t)?.days || 0)])) })) };
  });
  route("PUT", "/api/leaves/balances/:id", { cap: "*" }, async ({ params, body, user }) => {
    const id = intId(params.id); if (!await one("SELECT 1 x FROM accounts WHERE id=?", id)) throw notFound();
    for (const t of ["sick", "regular", "casual"]) {
      if (body[t] == null) continue; const d = num(body[t], -1); if (d < 0 || d > 365) throw bad("الرصيد من 0 إلى 365");
      if (await one("SELECT 1 x FROM leave_balances WHERE account_id=? AND type=?", id, t)) await run("UPDATE leave_balances SET days=? WHERE account_id=? AND type=?", d, id, t); else await run("INSERT INTO leave_balances (account_id,type,days) VALUES (?,?,?)", id, t, d);
    }
    await audit(user, "leave_balance", "account", id, JSON.stringify({ s: body.sick, r: body.regular, c: body.casual })); return { ok: true };
  });

  /* ───── تحويل العهدة بين الفنيين ───── */
  route("POST", "/api/wh/custody/transfer", { cap: "custody.transfer" }, async ({ body, user }) => {
    const from = intId(body.fromId), to = intId(body.toId), name = need(body.itemName, "الصنف", 200), qty = Math.trunc(num(body.quantity, 0));
    if (from === to) throw bad("اختر فنيَّين مختلفَين"); if (qty < 1) throw bad("الكمية غير صالحة");
    const a = await one("SELECT id, display_name n FROM accounts WHERE id=? AND role='technician' AND disabled=0", from), b = await one("SELECT id, display_name n FROM accounts WHERE id=? AND role='technician' AND disabled=0", to);
    if (!a || !b) throw bad("الفني غير موجود");
    const dec = await run("UPDATE custody SET quantity=quantity-?, updated_at=CURRENT_TIMESTAMP WHERE technician_id=? AND item_name=? AND quantity>=?", qty, from, name, qty);
    if (!(dec.affectedRows ?? dec.changes)) throw bad("كمية العهدة عند الفني المصدر غير كافية");
    await run("INSERT INTO custody (technician_id,item_name,quantity,unit) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE quantity=quantity+VALUES(quantity), updated_at=CURRENT_TIMESTAMP", to, name, qty, "قطعة");
    await run("INSERT INTO custody_transfers (from_id,to_id,item_name,quantity,note,by_id) VALUES (?,?,?,?,?,?)", from, to, name, qty, str(body.note, 300), user.id);
    await notify(from, "custody", "تحويل عهدة", `تم تحويل ${qty} ${name} إلى ${b.n}`); await notify(to, "custody", "استلام عهدة", `استلمت ${qty} ${name} من ${a.n}`);
    await audit(user, "custody_transfer", "custody", from, `${name} ×${qty}: ${a.n} → ${b.n}`); return { ok: true };
  });
  route("GET", "/api/wh/custody/transfers", { cap: "custody.transfer" }, async () => ({
    transfers: await q("SELECT t.id, t.item_name itemName, t.quantity, t.note, t.created_at createdAt, f.display_name fromName, o.display_name toName, u.display_name byName FROM custody_transfers t JOIN accounts f ON f.id=t.from_id JOIN accounts o ON o.id=t.to_id JOIN accounts u ON u.id=t.by_id ORDER BY t.id DESC LIMIT 100"),
  }));

  return { warrantyFor };
}
