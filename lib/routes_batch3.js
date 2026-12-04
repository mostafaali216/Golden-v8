import { randomBytes } from "node:crypto";
import { bad, notFound, forbidden, intId, str, num, STATUS_LABELS, can } from "./util.js";
import { createHash } from "node:crypto";

/** الدفعة 3/4: تتبع العميل، قاعدة العملاء، الجدول الأسبوعي واقتراح الفني، الجلسات، سلة المحذوفات */
export function registerBatch3({ q, one, run, route, tokenFrom }) {
  const hits = new Map(), limited = ip => { const n = Date.now(), a = (hits.get(ip) || []).filter(t => n - t < 60_000); a.push(n); hits.set(ip, a); return a.length > 30; };
  const sha = v => createHash("sha256").update(v).digest("hex");

  /* ───── تتبع الطلب للعميل ───── */
  route("POST", "/api/orders/:id/track-link", { cap: "orders.read" }, async ({ params }) => {
    const id = intId(params.id), o = await one("SELECT id, track_token FROM orders WHERE id=?", id); if (!o) throw notFound("البلاغ غير موجود");
    let t = o.track_token; if (!t) { t = randomBytes(18).toString("hex"); await run("UPDATE orders SET track_token=? WHERE id=?", t, id); } return { token: t };
  });
  route("GET", "/api/public/track/:token", { public: true }, async ({ params, ip }) => {
    if (limited(ip)) throw bad("طلبات كثيرة"); if (!/^[a-f0-9]{36}$/.test(params.token)) throw notFound("الرابط غير صالح");
    const o = await one("SELECT o.id, o.customer_name, o.status, o.product_type, o.brand, o.scheduled_for, o.created_at, o.opened_at, t.display_name tech FROM orders o LEFT JOIN accounts t ON t.id=o.assigned_to WHERE o.track_token=?", params.token); if (!o) throw notFound("الرابط غير صالح");
    const steps = [["استلام الطلب", true], ["إسناد لفني", !!o.tech], ["الفني استلم الطلب", !!o.opened_at], ["تمت الزيارة", ["completed"].includes(o.status)]];
    return { number: o.id, customer: String(o.customer_name).split(" ")[0], status: STATUS_LABELS[o.status] || o.status, device: [o.product_type, o.brand].filter(Boolean).join(" "), technician: o.tech ? String(o.tech).split(" ")[0] : null, scheduledFor: o.scheduled_for ? String(o.scheduled_for).slice(0, 10) : null, createdAt: o.created_at, steps: steps.map(([label, done]) => ({ label, done })) };
  });

  /* ───── قاعدة العملاء (مجمّعة بالهاتف) ───── */
  route("GET", "/api/customers", { cap: "orders.read" }, async ({ query }) => {
    const term = str(query.q, 60), p = [], w = ["phone1 IS NOT NULL", "phone1<>''"]; if (term) { w.push("(customer_name LIKE ? OR phone1 LIKE ? OR phone2 LIKE ? OR address LIKE ?)"); p.push(...Array(4).fill(`%${term}%`)); }
    const rows = await q(`SELECT phone1 phone, MAX(customer_name) name, MAX(address) address, COUNT(*) orders, MAX(created_at) last_at, SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END) done FROM orders WHERE ${w.join(" AND ")} GROUP BY phone1 ORDER BY last_at DESC LIMIT 100`, ...p);
    return { customers: rows.map(r => ({ phone: r.phone, name: r.name, address: r.address, orders: Number(r.orders), completed: Number(r.done), lastAt: r.last_at })) };
  });
  route("GET", "/api/customers/orders", { cap: "orders.read" }, async ({ query }) => {
    const phone = str(query.phone, 40); if (!phone) throw bad("الهاتف مطلوب");
    return { orders: (await q("SELECT id, status, product_type, brand, model, serial_number, created_at, scheduled_for FROM orders WHERE phone1=? ORDER BY id DESC LIMIT 100", phone)).map(o => ({ id: o.id, status: o.status, statusLabel: STATUS_LABELS[o.status] || o.status, productType: o.product_type, brand: o.brand, model: o.model, serial: o.serial_number, createdAt: o.created_at, scheduledFor: o.scheduled_for ? String(o.scheduled_for).slice(0, 10) : null })) };
  });

  /* ───── الجدول الأسبوعي واقتراح الفني ───── */
  route("GET", "/api/schedule", { cap: "orders.read" }, async ({ query }) => {
    const from = /^\d{4}-\d{2}-\d{2}$/.test(query.from || "") ? query.from : new Date().toISOString().slice(0, 10), to = new Date(Date.parse(from) + 6 * 864e5).toISOString().slice(0, 10);
    const techs = await q("SELECT id, display_name name FROM accounts WHERE role='technician' AND disabled=0 ORDER BY display_name");
    const ords = await q("SELECT id, customer_name, assigned_to, scheduled_for, status, address FROM orders WHERE scheduled_for BETWEEN ? AND ? AND status NOT IN ('cancelled') ORDER BY scheduled_for, id", from, to);
    const leaves = await q("SELECT account_id, date_from, date_to, type FROM leave_requests WHERE status='approved' AND date_to>=? AND date_from<=?", from, to);
    const unassigned = await q("SELECT id, customer_name, address, scheduled_for, product_type, brand FROM orders WHERE assigned_to IS NULL AND status IN ('new') ORDER BY id DESC LIMIT 30");
    return { from, to, technicians: techs, orders: ords.map(o => ({ id: o.id, customer: o.customer_name, techId: o.assigned_to, day: String(o.scheduled_for).slice(0, 10), status: o.status })), leaves: leaves.map(l => ({ techId: l.account_id, from: String(l.date_from).slice(0, 10), to: String(l.date_to).slice(0, 10), type: l.type })), unassigned: unassigned.map(o => ({ id: o.id, customer: o.customer_name, address: o.address, day: o.scheduled_for ? String(o.scheduled_for).slice(0, 10) : null, device: [o.product_type, o.brand].filter(Boolean).join(" ") })) };
  });
  route("GET", "/api/orders/:id/suggest", { cap: "orders.read" }, async ({ params }) => {
    const id = intId(params.id), o = await one("SELECT id, address, scheduled_for FROM orders WHERE id=?", id); if (!o) throw notFound("البلاغ غير موجود");
    const day = o.scheduled_for ? String(o.scheduled_for).slice(0, 10) : new Date().toISOString().slice(0, 10), area = String(o.address || "").split(/[،,\-]/).map(x => x.trim()).filter(x => x.length > 2).slice(-2);
    const techs = await q("SELECT id, display_name name FROM accounts WHERE role='technician' AND disabled=0");
    const out = [];
    for (const t of techs) {
      const onLeave = await one("SELECT 1 x FROM leave_requests WHERE account_id=? AND status='approved' AND date_from<=? AND date_to>=?", t.id, day, day);
      const open = Number((await one("SELECT COUNT(*) n FROM orders WHERE assigned_to=? AND status IN ('assigned','opened','in_progress','postponed','needs_parts','parts_available')", t.id)).n);
      const sameDay = Number((await one("SELECT COUNT(*) n FROM orders WHERE assigned_to=? AND scheduled_for=? AND status<>'cancelled'", t.id, day)).n);
      let near = 0; for (const a of area) near += Number((await one("SELECT COUNT(*) n FROM orders WHERE assigned_to=? AND address LIKE ? AND created_at>=?", t.id, `%${a}%`, new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 19).replace("T", " "))).n) > 0 ? 1 : 0;
      out.push({ id: t.id, name: t.name, onLeave: !!onLeave, open, sameDay, nearArea: near > 0, score: onLeave ? -100 : (near > 0 ? 6 : 0) - sameDay * 2 - open * 0.5 });
    }
    return { day, suggestions: out.sort((a, b) => b.score - a.score) };
  });

  /* ───── الجلسات النشطة ───── */
  route("GET", "/api/auth/sessions", {}, async ({ user, req }) => { const cur = sha(tokenFrom(req) || ""); return { sessions: (await q("SELECT id, ip, ua, created_at, expires_at FROM sessions WHERE account_id=? AND expires_at>? ORDER BY created_at DESC LIMIT 20", user.id, Date.now())).map(s => ({ id: s.id.slice(0, 12), ip: s.ip, device: String(s.ua || "").slice(0, 80), createdAt: s.created_at, current: s.id === cur })) }; });
  route("DELETE", "/api/auth/sessions/:sid", {}, async ({ params, user }) => { const row = (await q("SELECT id FROM sessions WHERE account_id=?", user.id)).find(s => s.id.startsWith(String(params.sid))); if (!row) throw notFound(); await run("DELETE FROM sessions WHERE id=?", row.id); return { ok: true }; });
  route("POST", "/api/auth/logout-others", {}, async ({ user, req }) => { await run("DELETE FROM sessions WHERE account_id=? AND id<>?", user.id, sha(tokenFrom(req) || "")); return { ok: true }; });

  /* ───── سلة المحذوفات ───── */
  route("GET", "/api/recycle", { cap: "*" }, async () => ({ items: (await q("SELECT id, entity, ref_id, title, deleted_at, (SELECT display_name FROM accounts WHERE id=deleted_by) by_name FROM recycle_bin ORDER BY id DESC LIMIT 100")).map(r => ({ id: r.id, entity: r.entity, refId: r.ref_id, title: r.title, deletedAt: r.deleted_at, by: r.by_name })) }));
  route("POST", "/api/recycle/:id/restore", { cap: "*" }, async ({ params }) => {
    const r = await one("SELECT * FROM recycle_bin WHERE id=?", intId(params.id)); if (!r) throw notFound();
    const d = JSON.parse(r.data_json), cols = o => Object.keys(o).filter(k => /^[a-z_0-9]+$/.test(k) && !["technician_name"].includes(k));
    if (await one("SELECT 1 x FROM orders WHERE id=?", d.order.id)) throw bad("البلاغ موجود بالفعل");
    const oc = cols(d.order); await run(`INSERT INTO orders (${oc.join(",")}) VALUES (${oc.map(() => "?").join(",")})`, ...oc.map(k => d.order[k]));
    for (const v of d.visits || []) { const vc = cols(v); await run(`INSERT INTO visits (${vc.join(",")}) VALUES (${vc.map(() => "?").join(",")})`, ...vc.map(k => v[k])); }
    await run("DELETE FROM recycle_bin WHERE id=?", r.id); return { ok: true, orderId: d.order.id };
  });
  route("DELETE", "/api/recycle/:id", { cap: "*" }, async ({ params }) => { await run("DELETE FROM recycle_bin WHERE id=?", intId(params.id)); return { ok: true }; });
}
