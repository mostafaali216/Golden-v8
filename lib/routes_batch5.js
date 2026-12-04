import { gzipSync } from "node:zlib";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { bad, notFound, intId, num, str, money, HttpError, forbidden } from "./util.js";
import { buildXlsx } from "./xlsx.js";
import { sendBytes } from "./http.js";
import { deleteObject } from "./storage.js";
import { dayStr } from "./routes_batch4.js";

const addDays = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const RE = { absent: "العميل غير موجود", refused: "العميل رفض الصيانة", part_missing: "قطعة غير متوفرة", address: "عنوان خاطئ/تعذر الوصول", reschedule: "طلب العميل التأجيل", other: "سبب آخر" };
const r2 = x => Math.round(x * 100) / 100;

/** الدفعة 5: عمولات، ربحية، تحليلات، جرد، تنبيه مخزون، سجل تدقيق، نسخ احتياطي، تقارير مجدولة، تحديث EXE */
export function registerBatch5({ q, one, run, route, putObject, getObject, setting }) {
  const insId = r => Number(r.insertId ?? r.lastInsertRowid ?? r.id);
  const audit = (user, action, entity, id, details, amount = null) => run("INSERT INTO audit (action,entity,entity_id,amount,details,actor_id) VALUES (?,?,?,?,?,?)", action, entity, id, amount, String(details).slice(0, 250), user.id);
  const notify = (to, type, title, msg) => run("INSERT INTO notifications (recipient_id,type,title,message) VALUES (?,?,?,?)", to, type, title, String(msg).slice(0, 250));
  const setSetting = async (k, v) => { if (await one("SELECT 1 x FROM settings WHERE `key`=?", k)) await run("UPDATE settings SET value=? WHERE `key`=?", String(v), k); else await run("INSERT INTO settings (`key`,value) VALUES (?,?)", k, String(v)); };
  const bosses = roles => q(`SELECT id FROM accounts WHERE disabled=0 AND role IN (${roles.map(() => "?").join(",")})`, ...roles);
  const range = (f, t) => { const to = /^\d{4}-\d{2}-\d{2}$/.test(t || "") ? t : dayStr(), from = /^\d{4}-\d{2}-\d{2}$/.test(f || "") ? f : addDays(to, -29); return { from, to, toX: addDays(to, 1) }; };

  /* ───── العمولات ───── */
  const commissions = async month => {
    const m = /^\d{4}-\d{2}$/.test(month || "") ? month : dayStr().slice(0, 7), [y, mo] = m.split("-").map(Number), from = `${m}-01`, to = mo === 12 ? `${y + 1}-01-01` : `${y}-${String(mo + 1).padStart(2, "0")}-01`;
    const techs = await q("SELECT id, display_name name, commission_pct pct FROM accounts WHERE role='technician' AND disabled=0 ORDER BY display_name");
    const v = await q("SELECT technician_id id, COUNT(*) n, COALESCE(SUM(customer_charge+company_price),0) rev FROM visits WHERE status='completed' AND submitted_at>=? AND submitted_at<? GROUP BY technician_id", from, to);
    const e = await q("SELECT technician_id id, COALESCE(SUM(amount),0) amt FROM tech_expenses WHERE status='approved' AND decided_at>=? AND decided_at<? GROUP BY technician_id", from, to);
    return { month: m, rows: techs.map(t => { const a = v.find(x => x.id === t.id), rev = Number(a?.rev || 0), pct = Number(t.pct || 0); return { id: t.id, name: t.name, pct, visits: Number(a?.n || 0), revenue: r2(rev), commission: r2(rev * pct / 100), approvedExpenses: r2(Number(e.find(x => x.id === t.id)?.amt || 0)) }; }) };
  };
  route("GET", "/api/finance/commissions", { cap: "finance.read" }, async ({ query }) => commissions(query.month));
  route("PUT", "/api/finance/commission/:id", { cap: "finance.write" }, async ({ params, body, user }) => {
    const id = intId(params.id), pct = num(body.pct, -1); if (pct < 0 || pct > 50) throw bad("النسبة من 0 إلى 50");
    if (!await one("SELECT 1 x FROM accounts WHERE id=? AND role='technician'", id)) throw notFound("فني غير موجود");
    await run("UPDATE accounts SET commission_pct=? WHERE id=?", pct, id); await audit(user, "commission_pct", "account", id, `${pct}%`); return { ok: true };
  });
  route("GET", "/api/me/commission", { cap: "tech.self" }, async ({ query, user }) => { const c = await commissions(query.month); return { month: c.month, ...(c.rows.find(r => r.id === user.id) || {}) }; });

  /* ───── تحليلات: ربحية + أعطال + تقييمات + أسباب التعذر ───── */
  const analytics = async (f, t) => {
    const { from, to, toX } = range(f, t);
    const vis = await q("SELECT v.technician_id tid, t.display_name tname, t.commission_pct pct, o.product_type device, o.brand, COALESCE(NULLIF(v.actual_fault,''),NULLIF(o.reported_fault,'')) fault, v.customer_charge cc, v.company_price cp, v.parts_cost pc, v.tech_price tp, v.customer_rating rating, SUBSTR(v.submitted_at,1,7) mon FROM visits v JOIN orders o ON o.id=v.order_id JOIN accounts t ON t.id=v.technician_id WHERE v.status='completed' AND v.submitted_at>=? AND v.submitted_at<?", from, toX);
    const grp = (key, label) => { const m = new Map(); for (const v of vis) { const k = key(v) || "غير محدد", g = m.get(k) || { name: k, visits: 0, revenue: 0, parts: 0, techPay: 0, commission: 0, profit: 0 }; const rev = Number(v.cc) + Number(v.cp), com = rev * Number(v.pct || 0) / 100; g.visits++; g.revenue += rev; g.parts += Number(v.pc); g.techPay += Number(v.tp); g.commission += com; g.profit += rev - Number(v.pc) - Number(v.tp) - com; m.set(k, g); } return [...m.values()].map(g => Object.fromEntries(Object.entries(g).map(([k, x]) => [k, typeof x === "number" ? r2(x) : x]))).sort((a, b) => b.profit - a.profit); };
    const byTech = grp(v => v.tname), byDevice = grp(v => v.device), byMonth = grp(v => v.mon).sort((a, b) => a.name < b.name ? -1 : 1);
    const sum = k => r2(byTech.reduce((s, g) => s + g[k], 0)), exp = Number((await one("SELECT COALESCE(SUM(amount),0) s FROM tech_expenses WHERE status='approved' AND decided_at>=? AND decided_at<?", from, toX)).s);
    const totals = { visits: vis.length, revenue: sum("revenue"), parts: sum("parts"), techPay: sum("techPay"), commission: sum("commission"), techExpenses: r2(exp), profit: r2(sum("profit") - exp) };
    const fm = new Map(); for (const v of vis) if (v.fault) { const g = fm.get(v.fault) || { name: v.fault, count: 0, devices: {} }; g.count++; g.devices[v.device || "—"] = (g.devices[v.device || "—"] || 0) + 1; fm.set(v.fault, g); }
    const faults = [...fm.values()].sort((a, b) => b.count - a.count).slice(0, 15).map(g => ({ name: g.name, count: g.count, topDevice: Object.entries(g.devices).sort((a, b) => b[1] - a[1])[0][0] }));
    const rm = new Map(); for (const v of vis) if (v.rating != null) { const g = rm.get(v.tname) || { name: v.tname, n: 0, sum: 0, low: 0 }; g.n++; g.sum += Number(v.rating); if (Number(v.rating) <= 2) g.low++; rm.set(v.tname, g); }
    const ratings = [...rm.values()].map(g => ({ name: g.name, count: g.n, avg: r2(g.sum / g.n), low: g.low })).sort((a, b) => b.avg - a.avg);
    const inc = await q("SELECT reason, COUNT(*) n FROM order_incidents WHERE created_at>=? AND created_at<? GROUP BY reason ORDER BY n DESC", from, toX);
    const incidents = inc.map(r => ({ reason: r.reason, label: RE[r.reason] || r.reason, count: Number(r.n) }));
    const orders = Number((await one("SELECT COUNT(*) n FROM orders WHERE created_at>=? AND created_at<?", from, toX)).n);
    const low = Number((await one("SELECT COUNT(*) n FROM wh_items WHERE active=1 AND min_quantity>0 AND quantity<=min_quantity")).n);
    return { from, to, orders, totals, byTech, byDevice, byMonth, faults, ratings, incidents, lowStock: low };
  };
  route("GET", "/api/reports/analytics", { cap: "finance.read" }, async ({ query }) => analytics(query.from, query.to));

  /* ───── المخزون: حد أدنى + جرد ───── */
  route("GET", "/api/wh/low-stock", { cap: "wh.read" }, async () => (await q("SELECT id,name,unit,quantity,min_quantity FROM wh_items WHERE active=1 AND min_quantity>0 AND quantity<=min_quantity ORDER BY (quantity*1.0/min_quantity), name")).map(r => ({ id: r.id, name: r.name, unit: r.unit, quantity: Number(r.quantity), min: Number(r.min_quantity), suggested: Math.max(Number(r.min_quantity) * 2 - Number(r.quantity), 1) })));
  const lowStockTick = async () => {
    const items = await q("SELECT id,name,quantity,min_quantity FROM wh_items WHERE active=1 AND min_quantity>0"), rec = await bosses(["admin", "warehouse"]);
    for (const it of items) {
      const k = `lowstock.${it.id}`, low = Number(it.quantity) <= Number(it.min_quantity), flagged = (await setting(k, "0")) === "1";
      if (low && !flagged) { for (const a of rec) await notify(a.id, "low_stock", "⚠️ مخزون منخفض", `${it.name}: المتبقي ${it.quantity} (الحد الأدنى ${it.min_quantity})`); await setSetting(k, "1"); }
      else if (!low && flagged) await setSetting(k, "0");
    }
  };
  const stOut = r => ({ id: r.id, status: r.status, note: r.note, applied: !!r.applied, by: r.author, at: r.created_at, closedAt: r.closed_at });
  route("GET", "/api/wh/stocktakes", { cap: "wh.read" }, async () => (await q("SELECT s.*, a.display_name author FROM stocktakes s LEFT JOIN accounts a ON a.id=s.created_by ORDER BY s.id DESC LIMIT 30")).map(stOut));
  route("POST", "/api/wh/stocktakes", { cap: "wh.write" }, async ({ body, user }) => {
    if (await one("SELECT 1 x FROM stocktakes WHERE status='open'")) throw bad("يوجد جرد مفتوح بالفعل؛ أغلقه أولًا");
    const id = insId(await run("INSERT INTO stocktakes (note,created_by) VALUES (?,?)", str(body.note, 300), user.id));
    for (const it of await q("SELECT id,name,quantity FROM wh_items WHERE active=1 ORDER BY name")) await run("INSERT INTO stocktake_lines (stocktake_id,item_id,item_name,system_qty) VALUES (?,?,?,?)", id, it.id, it.name, it.quantity);
    await audit(user, "stocktake_open", "stocktake", id, "بدء جرد"); return { id };
  });
  route("GET", "/api/wh/stocktakes/:id", { cap: "wh.read" }, async ({ params }) => {
    const id = intId(params.id), s = await one("SELECT * FROM stocktakes WHERE id=?", id); if (!s) throw notFound();
    return { ...stOut({ ...s, by: null }), lines: (await q("SELECT id,item_id,item_name,system_qty,counted_qty FROM stocktake_lines WHERE stocktake_id=? ORDER BY item_name", id)).map(l => ({ id: l.id, itemId: l.item_id, name: l.item_name, system: Number(l.system_qty), counted: l.counted_qty == null ? null : Number(l.counted_qty) })) };
  });
  route("PUT", "/api/wh/stocktakes/:id/lines", { cap: "wh.write", maxBody: 3e6 }, async ({ params, body }) => {
    const id = intId(params.id), s = await one("SELECT status FROM stocktakes WHERE id=?", id); if (!s) throw notFound(); if (s.status !== "open") throw bad("الجرد مغلق");
    for (const l of Array.isArray(body.lines) ? body.lines.slice(0, 2000) : []) { const c = l.counted === null || l.counted === "" ? null : Math.floor(num(l.counted, NaN)); if (c !== null && (!Number.isFinite(c) || c < 0)) continue; await run("UPDATE stocktake_lines SET counted_qty=? WHERE id=? AND stocktake_id=?", c, intId(l.id), id); }
    return { ok: true };
  });
  route("POST", "/api/wh/stocktakes/:id/close", { cap: "wh.write" }, async ({ params, body, user }) => {
    const id = intId(params.id), s = await one("SELECT * FROM stocktakes WHERE id=?", id); if (!s) throw notFound(); if (s.status !== "open") throw bad("الجرد مغلق بالفعل");
    let n = 0; if (body.apply) for (const l of await q("SELECT * FROM stocktake_lines WHERE stocktake_id=? AND counted_qty IS NOT NULL AND counted_qty<>system_qty", id)) { await run("UPDATE wh_items SET quantity=?, updated_at=CURRENT_TIMESTAMP WHERE id=?", l.counted_qty, l.item_id); await audit(user, "stocktake_adjust", "wh_item", l.item_id, `${l.item_name}: ${l.system_qty} → ${l.counted_qty}`); n++; }
    await run("UPDATE stocktakes SET status='closed', applied=?, closed_at=CURRENT_TIMESTAMP WHERE id=?", body.apply ? 1 : 0, id); await audit(user, "stocktake_close", "stocktake", id, `تسوية ${n} صنف`); return { ok: true, adjusted: n };
  });

  /* ───── سجل التدقيق الشامل ───── */
  route("GET", "/api/audit", { cap: "*" }, async ({ query }) => {
    const w = [], p = []; if (query.entity) { w.push("a.entity=?"); p.push(String(query.entity).slice(0, 40)); } if (query.actor) { w.push("a.actor_id=?"); p.push(intId(query.actor)); }
    if (query.q) { w.push("(a.details LIKE ? OR a.action LIKE ?)"); p.push(`%${String(query.q).slice(0, 60)}%`, `%${String(query.q).slice(0, 60)}%`); }
    if (/^\d{4}-\d{2}-\d{2}$/.test(query.from || "")) { w.push("a.created_at>=?"); p.push(query.from); } if (/^\d{4}-\d{2}-\d{2}$/.test(query.to || "")) { w.push("a.created_at<?"); p.push(addDays(query.to, 1)); }
    const lim = Math.min(Math.max(Math.floor(num(query.limit, 100)), 1), 300), off = Math.max(Math.floor(num(query.offset, 0)), 0);
    const rows = await q(`SELECT a.*, u.display_name actor FROM audit a LEFT JOIN accounts u ON u.id=a.actor_id ${w.length ? "WHERE " + w.join(" AND ") : ""} ORDER BY a.id DESC LIMIT ${lim} OFFSET ${off}`, ...p);
    return { rows: rows.map(r => ({ id: r.id, action: r.action, entity: r.entity, entityId: r.entity_id, amount: r.amount == null ? null : Number(r.amount), details: r.details, actor: r.actor, at: r.created_at })), entities: (await q("SELECT DISTINCT entity FROM audit ORDER BY entity LIMIT 60")).map(r => r.entity) };
  });

  /* ───── النسخ الاحتياطي ───── */
  const SKIP_T = /^(sessions|push_tokens|backups|_migrations|sqlite_.*)$/;
  const tableNames = async () => { try { return (await q("SHOW TABLES")).map(r => Object.values(r)[0]); } catch { return (await q("SELECT name FROM sqlite_master WHERE type='table'")).map(r => r.name); } };
  const backupNow = async kind => {
    const at = new Date().toISOString();
    try {
      const out = {}; let rows = 0, tn = 0;
      for (const t of await tableNames()) { if (SKIP_T.test(t) || !/^\w+$/.test(t)) continue; out[t] = await q(`SELECT * FROM ${t}`); rows += out[t].length; tn++; }
      const gz = gzipSync(Buffer.from(JSON.stringify({ app: "golden", createdAt: at, tables: out }))), key = `backups/golden-${at.replace(/[^0-9]/g, "").slice(0, 14)}-${kind}`;
      await putObject(key, gz, "application/gzip");
      const id = insId(await run("INSERT INTO backups (path,size,tables_n,rows_n,kind,status) VALUES (?,?,?,?,?,'ok')", key, gz.length, tn, rows, kind));
      const keep = Math.max(2, Math.floor(num(await setting("backup.keep", "7"), 7)));
      for (const old of (await q("SELECT id,path FROM backups WHERE status='ok' AND kind='auto' ORDER BY id DESC")).slice(keep)) { if (old.path) await deleteObject(old.path); await run("DELETE FROM backups WHERE id=?", old.id); }
      return { id, size: gz.length, tables: tn, rows };
    } catch (e) {
      await run("INSERT INTO backups (size,kind,status,error) VALUES (0,?,'failed',?)", kind, String(e.message).slice(0, 300));
      for (const a of await bosses(["admin"])) await notify(a.id, "backup_failed", "❌ فشل النسخ الاحتياطي", String(e.message)); throw e;
    }
  };
  const bkOut = r => ({ id: r.id, size: Number(r.size), tables: r.tables_n, rows: Number(r.rows_n), kind: r.kind, status: r.status, error: r.error, at: r.created_at });
  route("GET", "/api/backups", { cap: "*" }, async () => ({ enabled: (await setting("backup.enabled", "1")) === "1", keep: num(await setting("backup.keep", "7"), 7), hour: num(await setting("backup.hour", "1"), 1), items: (await q("SELECT * FROM backups ORDER BY id DESC LIMIT 40")).map(bkOut) }));
  route("POST", "/api/backups", { cap: "*" }, async ({ user }) => { const r = await backupNow("manual"); await audit(user, "backup_manual", "backup", r.id, `${r.tables} جدول / ${r.rows} صف`); return r; });


  /* قائمة الأسعار: سعر الأعطال (أجرة الإصلاح) + أسعار القطع من المخزن */
  route("GET", "/api/price-list", { cap: "catalog.read" }, async () => ({
    faults: (await q("SELECT id, device_key, name, price FROM faults ORDER BY device_key, name")).map(f => ({ id: f.id, deviceKey: f.device_key, name: f.name, price: f.price == null ? null : Number(f.price) })),
    parts: (await q("SELECT id, name, sku, part_code, brand, device_type, unit_price FROM wh_items WHERE active=1 ORDER BY brand, device_type, name")).map(i => ({ id: i.id, name: i.name, code: i.part_code || i.sku || "", brand: i.brand, deviceType: i.device_type, price: Number(i.unit_price) })),
  }));
  route("PUT", "/api/price-list/fault/:id", { cap: "finance.write" }, async ({ params, body, user }) => {
    const id = intId(params.id), p = body.price === null || body.price === "" ? null : money(body.price); if (p !== null && p < 0) throw bad("سعر غير صالح");
    if (!await one("SELECT 1 x FROM faults WHERE id=?", id)) throw notFound(); await run("UPDATE faults SET price=? WHERE id=?", p, id); await audit(user, "fault_price", "fault", id, `${p ?? "بدون"}`, p); return { ok: true };
  });
  route("PUT", "/api/price-list/part/:id", { cap: "finance.write" }, async ({ params, body, user }) => {
    const id = intId(params.id), p = money(body.price); if (!(p >= 0)) throw bad("سعر غير صالح");
    if (!await one("SELECT 1 x FROM wh_items WHERE id=?", id)) throw notFound(); await run("UPDATE wh_items SET unit_price=? WHERE id=?", p, id); await audit(user, "part_price", "wh_item", id, String(p), p); return { ok: true };
  });
  /* قوالب رسائل واتساب: يعدّلها المدير ويراها الجميع. المتغيرات: {customer} {number} {device} {tech} {date} */
  route("GET", "/api/wa-templates", {}, async () => { try { const v = JSON.parse(await one("SELECT value FROM settings WHERE `key`='wa.templates'").then(r => r?.value ?? "null")); return { templates: Array.isArray(v) ? v : null }; } catch { return { templates: null }; } });
  route("PUT", "/api/wa-templates", {}, async ({ body, user }) => {
    if (user.role !== "admin") throw forbidden();
    const list = Array.isArray(body.templates) ? body.templates.slice(0, 20).map(t => ({ title: str(t?.title, 60), text: str(t?.text, 1000) })).filter(t => t.title && t.text) : null;
    if (body.templates !== null && !list) throw bad("صيغة غير صحيحة");
    await setSetting("wa.templates", list && list.length ? JSON.stringify(list) : "null"); await audit(user, "wa_templates", "settings", 0, list ? `${list.length} قالب` : "افتراضي"); return { ok: true };
  });
  route("PUT", "/api/backups/settings", { cap: "*" }, async ({ body }) => { await setSetting("backup.enabled", body.enabled ? "1" : "0"); await setSetting("backup.keep", Math.min(30, Math.max(2, Math.floor(num(body.keep, 7))))); await setSetting("backup.hour", Math.min(23, Math.max(0, Math.floor(num(body.hour, 1))))); return { ok: true }; });
  route("GET", "/api/backups/:id/download", { cap: "*" }, async ({ params, req, res, user }) => {
    const b = await one("SELECT * FROM backups WHERE id=?", intId(params.id)); if (!b?.path) throw notFound(); const bytes = await getObject(b.path); if (!bytes) throw notFound("الملف غير موجود");
    await audit(user, "backup_download", "backup", b.id, String(b.created_at)); return sendBytes(req, res, Buffer.from(bytes), { mime: "application/gzip", disposition: "attachment", name: `golden-backup-${String(b.created_at).slice(0, 10)}.json.gz`, cache: "no-store" });
  });
  const backupTick = async () => {
    if ((await setting("backup.enabled", "1")) !== "1") return; const hour = num(await setting("backup.hour", "1"), 1);
    if (new Date().getUTCHours() < hour) return; const last = await one("SELECT created_at FROM backups WHERE kind='auto' ORDER BY id DESC LIMIT 1");
    if (last && Date.now() - Date.parse(String(last.created_at).replace(" ", "T") + "Z") < 20 * 3600e3) return; await backupNow("auto");
  };

  /* ───── تقارير مجدولة (أسبوعي/شهري) ───── */
  const makeReport = async (kind, from, to, title) => {
    const data = await analytics(from, to), id = insId(await run("INSERT INTO report_log (kind,period_from,period_to,title,data_json) VALUES (?,?,?,?,?)", kind, from, to, title, JSON.stringify(data)));
    for (const a of await bosses(["admin", "accountant"])) await notify(a.id, "report", `📊 ${title}`, `${data.totals.visits} زيارة · إيراد ${data.totals.revenue} · ربح ${data.totals.profit}`);
    return id;
  };
  const reportTick = async () => {
    const today = dayStr(), wd = new Date(today + "T00:00:00Z").getUTCDay();
    if ((await setting("report.weekly", "1")) === "1" && wd === num(await setting("report.weekday", "6"), 6) && (await setting("report.last.weekly", "")) !== today) { await setSetting("report.last.weekly", today); await makeReport("weekly", addDays(today, -7), addDays(today, -1), `التقرير الأسبوعي ${addDays(today, -7)} → ${addDays(today, -1)}`); }
    if ((await setting("report.monthly", "1")) === "1" && today.slice(8) === "01" && (await setting("report.last.monthly", "")) !== today.slice(0, 7)) { await setSetting("report.last.monthly", today.slice(0, 7)); const e = addDays(today, -1); await makeReport("monthly", e.slice(0, 7) + "-01", e, `التقرير الشهري ${e.slice(0, 7)}`); }
  };
  route("GET", "/api/reports/scheduled", { cap: "finance.read" }, async () => ({ weekly: (await setting("report.weekly", "1")) === "1", monthly: (await setting("report.monthly", "1")) === "1", weekday: num(await setting("report.weekday", "6"), 6), items: (await q("SELECT id,kind,period_from,period_to,title,created_at FROM report_log ORDER BY id DESC LIMIT 40")).map(r => ({ id: r.id, kind: r.kind, from: String(r.period_from).slice(0, 10), to: String(r.period_to).slice(0, 10), title: r.title, at: r.created_at })) }));
  route("PUT", "/api/reports/scheduled", { cap: "*" }, async ({ body }) => { await setSetting("report.weekly", body.weekly ? "1" : "0"); await setSetting("report.monthly", body.monthly ? "1" : "0"); await setSetting("report.weekday", Math.min(6, Math.max(0, Math.floor(num(body.weekday, 6))))); return { ok: true }; });
  route("POST", "/api/reports/scheduled/run", { cap: "finance.write" }, async ({ body, user }) => {
    const { from, to } = range(body.from, body.to), id = await makeReport("manual", from, to, `تقرير ${from} → ${to}`); await audit(user, "report_manual", "report", id, `${from} → ${to}`); return { id };
  });
  route("GET", "/api/reports/scheduled/:id", { cap: "finance.read" }, async ({ params }) => { const r = await one("SELECT * FROM report_log WHERE id=?", intId(params.id)); if (!r) throw notFound(); return { id: r.id, title: r.title, data: JSON.parse(r.data_json) }; });
  route("GET", "/api/reports/scheduled/:id/xlsx", { cap: "finance.read" }, async ({ params, res }) => {
    const r = await one("SELECT * FROM report_log WHERE id=?", intId(params.id)); if (!r) throw notFound(); const d = JSON.parse(r.data_json), t = d.totals;
    const buf = buildXlsx([
      { name: "ملخص", header: true, rtl: true, widths: [30, 18], rows: [["البند", "القيمة"], ["الفترة", `${d.from} → ${d.to}`], ["بلاغات جديدة", d.orders], ["زيارات مكتملة", t.visits], ["الإيراد", t.revenue], ["تكلفة القطع", t.parts], ["أجور الفنيين", t.techPay], ["العمولات", t.commission], ["مصروفات الفنيين", t.techExpenses], ["صافي الربح", t.profit], ["أصناف تحت الحد الأدنى", d.lowStock]] },
      { name: "الفنيون", header: true, rtl: true, widths: [24, 10, 14, 14, 14, 14, 14], rows: [["الفني", "زيارات", "إيراد", "قطع", "أجر", "عمولة", "ربح"], ...d.byTech.map(g => [g.name, g.visits, g.revenue, g.parts, g.techPay, g.commission, g.profit])] },
      { name: "الأجهزة", header: true, rtl: true, widths: [24, 10, 14, 14], rows: [["الجهاز", "زيارات", "إيراد", "ربح"], ...d.byDevice.map(g => [g.name, g.visits, g.revenue, g.profit])] },
      { name: "الأعطال", header: true, rtl: true, widths: [34, 10, 20], rows: [["العطل", "المرات", "أكثر جهاز"], ...d.faults.map(f => [f.name, f.count, f.topDevice])] },
      { name: "التقييمات", header: true, rtl: true, widths: [24, 10, 10, 10], rows: [["الفني", "عدد", "المتوسط", "منخفض"], ...d.ratings.map(g => [g.name, g.count, g.avg, g.low])] },
    ]);
    res.writeHead(200, { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Length": buf.length, "Content-Disposition": `attachment; filename="golden-report-${d.from}_${d.to}.xlsx"`, "Cache-Control": "no-store" }); res.end(buf); return res;
  });

  /* ───── تحديث تطبيق ويندوز (generic provider) ───── */
  route("GET", "/api/updates/:file", { public: true }, async ({ params, req, res }) => {
    const f = params.file; if (!/^[\w.\-]{1,120}$/.test(f) || f.startsWith(".")) throw notFound();
    let bytes; try { bytes = await readFile(join(resolve(process.env.UPDATES_DIR || "updates"), f)); } catch { throw new HttpError(404, "غير موجود"); }
    return sendBytes(req, res, bytes, { mime: f.endsWith(".yml") ? "text/yaml; charset=utf-8" : "application/octet-stream", cache: "no-cache" });
  });

  const startJobs = () => { const safe = fn => () => fn().catch(e => console.error("[batch5 job]", e.message)); for (const [fn, ms, first] of [[lowStockTick, 30 * 60e3, 40e3], [backupTick, 30 * 60e3, 60e3], [reportTick, 30 * 60e3, 90e3]]) { setInterval(safe(fn), ms).unref?.(); setTimeout(safe(fn), first).unref?.(); } };
  return { startJobs, lowStockTick, backupNow, reportTick };
}
