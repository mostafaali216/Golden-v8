export const ROLES = ["admin", "supervisor", "accountant", "follower", "warehouse", "technician", "partner"];
export const ROLE_LABELS = { admin: "مدير النظام", supervisor: "مشرف", accountant: "محاسب", follower: "متابعة", warehouse: "مخازن", technician: "فني", partner: "شريك" };
export const STATUS_LABELS = { new: "جديد", assigned: "مُسند", opened: "تم الفتح", in_progress: "قيد التنفيذ", pending_followup: "قيد المتابعة", completed: "تمت الزيارة", not_completed: "لم تتم بتقرير", postponed: "مؤجلة", cancelled: "ملغاة", needs_parts: "محتاج قطع غيار", parts_available: "تم التوفير", reopened: "معاد فتحها" };

/** من يستطيع ماذا. الفني محصور في طلباته فقط داخل المسارات نفسها. */
/* صلاحيات قابلة للمنح والسحب لكل مستخدم (المدير "*" يملك كل شيء ولا يتأثر) */
export const PERMS = [
  { key: "dashboard", label: "لوحة الإحصائيات", caps: ["dashboard"] },
  { key: "orders_view", label: "عرض البلاغات", caps: ["orders.read", "catalog.read", "accounts.list"] },
  { key: "orders_manage", label: "إنشاء البلاغات وتوزيعها", caps: ["orders.read", "orders.write", "orders.assign", "catalog.read", "accounts.list"] },
  { key: "followup", label: "المتابعة والاعتماد", caps: ["followup", "orders.read", "catalog.read", "accounts.list"] },
  { key: "archive", label: "أرشيف الزيارات", caps: ["archive", "orders.read", "accounts.list"] },
  { key: "complaints", label: "الشكاوى", caps: ["complaints", "orders.read"] },
  { key: "complaint_create", label: "تسجيل شكوى مرتبطة بزيارة", caps: ["complaint_create"] },
  { key: "warehouse_view", label: "عرض المخازن", caps: ["wh.read", "accounts.list"] },
  { key: "warehouse_manage", label: "إدارة المخازن والصرف", caps: ["wh.read", "wh.write", "accounts.list"] },
  { key: "finance_view", label: "عرض الحسابات", caps: ["finance.read", "accounts.list"] },
  { key: "finance_manage", label: "إدارة الحسابات (مصروفات/خزنة/سلف/خصومات)", caps: ["finance.read", "finance.write", "accounts.list"] },
  { key: "salary_manage", label: "تعديل الراتب الأساسي", caps: ["salary_manage"] },
  { key: "reports", label: "تقارير الفنيين", caps: ["reports", "accounts.list"] },
  { key: "kb_manage", label: "إدارة مكتبة الأعطال والحلول", caps: ["kb.manage", "kb.read"] },
  { key: "leave_approve", label: "اعتماد الإجازات والمأموريات", caps: ["leave.approve", "accounts.list"] },
  { key: "custody_transfer", label: "تحويل العهدة بين الفنيين", caps: ["custody.transfer", "wh.read", "accounts.list"] },
  { key: "device_dates", label: "تعديل تواريخ الشراء والتركيب", caps: ["device_dates", "orders.read"] },
];
export const PERM_KEYS = PERMS.map(p => p.key);
export const ROLE_PERMS = {
  supervisor: ["dashboard", "orders_view", "orders_manage", "followup", "archive", "complaints", "complaint_create", "reports", "warehouse_view", "leave_approve"],
  follower: ["dashboard", "orders_view", "followup", "archive", "complaints", "complaint_create", "reports"],
  accountant: ["dashboard", "orders_view", "archive", "finance_view", "finance_manage", "reports", "warehouse_view", "leave_approve"],
  warehouse: ["dashboard", "orders_view", "warehouse_view", "warehouse_manage", "custody_transfer"],
  partner: ["dashboard", "orders_view", "archive", "finance_view", "reports", "warehouse_view"],
  technician: [], admin: [],
};
const parsePerms = v => { try { const o = typeof v === "string" ? JSON.parse(v) : v; return { grant: Array.isArray(o?.grant) ? o.grant : [], revoke: Array.isArray(o?.revoke) ? o.revoke : [] }; } catch { return { grant: [], revoke: [] }; } };
/** مفاتيح الصلاحيات الفعلية للمستخدم = افتراضي الدور + المنح − السحب */
export function effectivePerms(user) {
  if (user.role === "admin" || user.role === "technician") return user.role === "admin" ? [...PERM_KEYS] : [];
  const { grant, revoke } = parsePerms(user.perms);
  return PERM_KEYS.filter(k => (ROLE_PERMS[user.role]?.includes(k) || grant.includes(k)) && !revoke.includes(k));
}
/** يحوّل القائمة المطلوبة إلى منح/سحب نسبةً لافتراضي الدور */
export function diffPerms(role, wanted) {
  const base = ROLE_PERMS[role] || [], w = PERM_KEYS.filter(k => wanted.includes(k));
  return { grant: w.filter(k => !base.includes(k)), revoke: base.filter(k => !w.includes(k)) };
}
const TECH_CAPS = ["catalog.read", "mine", "tech.self", "kb.read"];
export function capsOf(user) {
  if (user.role === "admin") return ["*"];
  if (user.role === "technician") return TECH_CAPS;
  const set = new Set(); for (const k of effectivePerms(user)) PERMS.find(p => p.key === k).caps.forEach(c => set.add(c)); return [...set];
}
/** can(user, cap) — يقبل كائن المستخدم (الأفضل) أو اسم الدور فقط (الافتراضي) */
export const can = (who, cap) => { const u = typeof who === "string" ? { role: who, perms: null } : who; const c = capsOf(u); return c.includes("*") || c.includes(cap); };
export const CAPS = Object.fromEntries(Object.keys(ROLE_PERMS).map(r => [r, capsOf({ role: r })]));

export class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
export const bad = m => new HttpError(400, m), forbidden = (m = "ليست لديك صلاحية لهذا الإجراء") => new HttpError(403, m), notFound = (m = "غير موجود") => new HttpError(404, m);

export const normalizeSerial = v => String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
export const str = (v, max = 500) => { if (v == null) return null; const s = String(v).trim(); return s ? s.slice(0, max) : null; };
export const need = (v, label, max = 200) => { const s = str(v, max); if (!s) throw bad(`${label} مطلوب`); return s; };
export const intId = v => { const n = Number(v); if (!Number.isInteger(n) || n < 1) throw bad("معرّف غير صالح"); return n; };
export const dateOnly = v => { if (v == null || v === "") return null; if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v)) || Number.isNaN(Date.parse(v))) throw bad("تاريخ غير صالح (YYYY-MM-DD)"); return v; };
export const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
export const money = v => Math.round(num(v) * 100) / 100;
export const monthRange = m => { const month = /^\d{4}-\d{2}$/.test(m || "") ? m : new Date().toISOString().slice(0, 7); const [y, mo] = month.split("-").map(Number); const next = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`; return { month, from: `${month}-01`, to: `${next}-01` }; };

/** أسعار الزيارات: party = company|technician، kind = ac|appliance، action = installation|maintenance|needs_parts */
export const PRICE_KEYS = ["company", "technician"].flatMap(p => ["appliance", "ac"].flatMap(k => ["installation", "maintenance", "needs_parts"].map(a => `${p}.${k}.${a}`)));
export function rateFor(pricing, party, productType, visitType, status) {
  if (!["completed", "needs_parts", "pending_followup"].includes(status)) return 0;
  const kind = productType === "تكييف" ? "ac" : "appliance";
  const action = status === "needs_parts" ? "needs_parts" : visitType === "installation" ? "installation" : "maintenance";
  return num(pricing[`${party}.${kind}.${action}`]);
}

export const DEFAULT_APPLIANCES = ["ثلاجة", "غسالة", "سخان غاز", "سخان كهربائي", "مبرد مياه", "ديب فريزر", "بوتجاز", "ميكروويف", "فرن بلت إن", "بوتجاز بلت إن"];
