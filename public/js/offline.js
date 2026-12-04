/* تخزين محلي للعمل بدون إنترنت: كاش قراءة (localStorage) + طابور زيارات معلّقة (IndexedDB) */
const PFX = "gc:";
export const cacheKeyOk = p => /^\/api\/(orders\/mine|orders\/\d+|catalog|appliance-types|me\/notifications|me\/statement\?.*)$/.test(p);
export function cacheSet(path, data) { try { localStorage.setItem(PFX + path, JSON.stringify({ at: Date.now(), data })); } catch { /* الحصة ممتلئة */ } }
export function cacheGet(path) { try { const v = JSON.parse(localStorage.getItem(PFX + path)); return v || null; } catch { return null; } }
export function cacheClear() { try { Object.keys(localStorage).filter(k => k.startsWith(PFX)).forEach(k => localStorage.removeItem(k)); } catch {} }

const idb = () => new Promise((ok, no) => { const r = indexedDB.open("golden-offline", 1); r.onupgradeneeded = () => r.result.createObjectStore("queue", { keyPath: "id", autoIncrement: true }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const tx = async (mode, fn) => { const db = await idb(); return new Promise((ok, no) => { const t = db.transaction("queue", mode), s = t.objectStore("queue"), r = fn(s); t.oncomplete = () => ok(r?.result); t.onerror = () => no(t.error); }); };
export const queueAdd = job => tx("readwrite", s => s.add({ ...job, at: Date.now() }));
export const queueAll = () => tx("readonly", s => s.getAll()).then(x => x || []);
export const queueDel = id => tx("readwrite", s => s.delete(id));
export const queuePut = job => tx("readwrite", s => s.put(job));
