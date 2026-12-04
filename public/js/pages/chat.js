import { compressVideo } from "../media.js";
import { h, icon, api, apiUrl, getToken, isNative, mediaBlobUrl, toast, modal, field, fmtNum, empty, openStream, downloadApi } from "../ui.js";
import { avatar } from "./profile.js";
import { EMOJI, QUICK_REACTIONS } from "../emoji.js";

const ROLE = { admin: "مدير النظام", supervisor: "مشرف", accountant: "محاسب", follower: "متابعة", warehouse: "مخازن", technician: "فني", partner: "شريك" };
const MAX_BYTES = 24 * 1024 * 1024;
const EDIT_WINDOW = 15 * 60_000;
const DOC_EXT = { pdf: "application/pdf", doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation", txt: "text/plain", csv: "text/csv", zip: "application/zip" };
const isTouch = matchMedia("(pointer: coarse)").matches;

/* ───────── أدوات الوقت والتنسيق ───────── */
const parseTs = v => { const t = Date.parse(String(v || "").includes("T") ? v : `${String(v || "").replace(" ", "T")}Z`); return Number.isFinite(t) ? t : 0; };
const clock = v => new Date(parseTs(v)).toLocaleTimeString("ar-EG-u-nu-latn", { hour: "numeric", minute: "2-digit" });
const dayKey = v => { const d = new Date(parseTs(v)); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
function dayLabel(v) {
  const d = new Date(parseTs(v)), today = new Date(), yest = new Date(Date.now() - 864e5);
  if (dayKey(v) === dayKey(today.toISOString())) return "اليوم";
  if (dayKey(v) === dayKey(yest.toISOString())) return "أمس";
  return d.toLocaleDateString("ar-EG-u-nu-latn", { weekday: "long", day: "numeric", month: "long", year: d.getFullYear() === today.getFullYear() ? undefined : "numeric" });
}
function listTime(v) {
  const t = parseTs(v); if (!t) return "";
  const d = new Date(t), now = new Date();
  if (dayKey(v) === dayKey(now.toISOString())) return clock(v);
  if (now - d < 6 * 864e5) return d.toLocaleDateString("ar-EG-u-nu-latn", { weekday: "short" });
  return d.toLocaleDateString("ar-EG-u-nu-latn", { day: "numeric", month: "numeric", year: "2-digit" });
}
function lastSeen(p) {
  if (p.online) return "متصل الآن";
  if (!p.lastSeenAt) return "غير متصل";
  const t = parseTs(p.lastSeenAt), diff = Date.now() - t;
  if (diff < 60_000) return "آخر ظهور الآن";
  if (diff < 3_600_000) return `آخر ظهور منذ ${fmtNum(Math.floor(diff / 60_000))} دقيقة`;
  const label = dayKey(p.lastSeenAt) === dayKey(new Date().toISOString()) ? "اليوم" : dayKey(p.lastSeenAt) === dayKey(new Date(Date.now() - 864e5).toISOString()) ? "أمس" : new Date(t).toLocaleDateString("ar-EG-u-nu-latn", { day: "numeric", month: "short" });
  return `آخر ظهور ${label} ${clock(p.lastSeenAt)}`;
}
const fmtSize = b => b == null ? "" : b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} ك.ب` : `${(b / 1024 / 1024).toFixed(1)} م.ب`;
const fmtDur = ms => { const s = Math.round((ms || 0) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const colorFor = id => `hsl(${(Number(id) * 67) % 360} 55% 38%)`;
const typeLabel = t => ({ image: "📷 صورة", video: "🎥 فيديو", audio: "🎤 رسالة صوتية", document: "📄 مستند" }[t] || "");
const readAsDataUrl = blob => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(new Error("تعذر قراءة الملف")); r.readAsDataURL(blob); });

async function compressImage(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 350 * 1024) return file;
  try {
    const bmp = await createImageBitmap(file), scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas"); canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
    const ctx = canvas.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(res => canvas.toBlob(res, "image/jpeg", 0.82));
    return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
  } catch { return file; }
}
function normalizeFile(file) {
  if (file.type) return file;
  const ext = file.name.split(".").pop()?.toLowerCase();
  return DOC_EXT[ext] ? new File([file], file.name, { type: DOC_EXT[ext] }) : file;
}

/* ───────── إشعارات وصوت التنبيه ───────── */
let audioCtx = null;
function beep() {
  try {
    audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain(); o.type = "sine"; o.frequency.value = 880;
    g.gain.setValueAtTime(0.0001, audioCtx.currentTime); g.gain.exponentialRampToValueAtTime(0.15, audioCtx.currentTime + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.35);
    o.connect(g); g.connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + 0.4);
  } catch {}
}

/* ───────── البث اللحظي العام (يعمل حتى لو لم تكن شاشة المحادثات مفتوحة) ───────── */
let stopStream = null, streamState = "closed", unreadTotal = 0, mutedConvs = new Set(), activeConv = null;
export const chatStreamState = () => streamState;
export async function refreshUnread() {
  try { unreadTotal = (await api("GET", "/api/chat/unread")).total; window.dispatchEvent(new CustomEvent("golden:chat-unread", { detail: unreadTotal })); } catch {}
}
export function startChatRealtime(user) {
  stopChatRealtime(); refreshUnread();
  if (!isNative && "Notification" in window && Notification.permission === "default") document.addEventListener("click", () => Notification.requestPermission().catch(() => {}), { once: true });
  stopStream = openStream("/api/chat/stream", ev => {
    window.dispatchEvent(new CustomEvent("golden:chat", { detail: ev }));
    if (ev.type === "message" && Number(ev.senderId) !== Number(user.id)) {
      refreshUnread();
      if (mutedConvs.has(Number(ev.conversationId))) return;
      const viewing = document.visibilityState === "visible" && document.hasFocus() && Number(activeConv) === Number(ev.conversationId);
      if (viewing) return;
      beep();
      if (document.visibilityState !== "visible" && "Notification" in window && Notification.permission === "granted") {
        try { const n = new Notification(ev.senderName || "رسالة جديدة", { body: ev.preview || "", icon: "/icons/icon-192.png", tag: `chat-${ev.conversationId}` }); n.onclick = () => { window.focus(); location.hash = "#/chat"; n.close(); }; } catch {}
      }
    } else if (ev.type === "receipt" || ev.type === "update") refreshUnread();
  }, state => { streamState = state; window.dispatchEvent(new CustomEvent("golden:chat-stream", { detail: state })); });
}
export function stopChatRealtime() { stopStream?.(); stopStream = null; streamState = "closed"; unreadTotal = 0; }

/* ───────── مكوّنات صغيرة ───────── */
const SVG = "http://www.w3.org/2000/svg";
function ticks(status) {
  const s = document.createElementNS(SVG, "svg"); s.setAttribute("viewBox", "0 0 18 12"); s.setAttribute("width", "17"); s.setAttribute("height", "12"); s.setAttribute("class", `tick ${status}`); s.setAttribute("aria-label", { sending: "جارٍ الإرسال", sent: "تم الإرسال", delivered: "تم التسليم", read: "تمت القراءة", failed: "فشل الإرسال" }[status] || "");
  const path = d => { const p = document.createElementNS(SVG, "path"); p.setAttribute("d", d); p.setAttribute("fill", "none"); p.setAttribute("stroke", "currentColor"); p.setAttribute("stroke-width", "1.6"); p.setAttribute("stroke-linecap", "round"); p.setAttribute("stroke-linejoin", "round"); s.append(p); };
  if (status === "sending") { path("M9 2.5v4l2.5 1.5"); const c = document.createElementNS(SVG, "circle"); c.setAttribute("cx", "9"); c.setAttribute("cy", "6"); c.setAttribute("r", "5"); c.setAttribute("fill", "none"); c.setAttribute("stroke", "currentColor"); c.setAttribute("stroke-width", "1.4"); s.append(c); }
  else if (status === "failed") path("M9 2v5M9 9.6v.2");
  else { path("M1.5 6.5 5 10l8-8.5"); if (status !== "sent") path("M7 8.5 8 9.5l8-8"); }
  return s;
}
const presenceDot = online => online ? h("i", { class: "online-dot", title: "متصل الآن" }) : null;
const personAvatar = (p, cls = "avatar chat-avatar") => h("span", { class: "avatar-wrap" }, avatar({ displayName: p.displayName || p.title, avatarUrl: p.avatarUrl }, cls), presenceDot(p.online));
const groupAvatar = (c, cls = "avatar chat-avatar") => c.avatarUrl ? avatar({ displayName: c.title, avatarUrl: c.avatarUrl }, cls) : h("span", { class: `${cls} group-avatar` }, icon("users", 20));
const convAvatar = (c, cls) => c.kind === "direct" ? personAvatar({ displayName: c.title, avatarUrl: c.avatarUrl, online: c.online }, cls) : groupAvatar(c, cls);

/** يحدّث الحاوية بأقل تغيير في DOM حتى لا تتوقف الوسائط الجارية */
function syncChildren(box, nodes) {
  let i = 0;
  for (const node of nodes) {
    const cur = box.children[i];
    if (cur !== node) box.insertBefore(node, cur || null);
    i++;
  }
  while (box.children.length > nodes.length) box.lastElementChild.remove();
}

/* ───────── مشغّل الرسائل الصوتية ───────── */
function voicePlayer(att, id, own) {
  const bars = []; let seed = id * 9301 + 49297;
  for (let i = 0; i < 32; i++) { seed = (seed * 9301 + 49297) % 233280; bars.push(0.25 + (seed / 233280) * 0.75); }
  let audio = null, rate = 1, loading = false;
  const dur = h("span", { class: "voice-dur" }, fmtDur(att.durationMs));
  const play = h("button", { type: "button", class: "voice-play", "aria-label": "تشغيل" }, icon("play", 18));
  const wave = h("div", { class: "voice-wave", role: "slider", "aria-label": "موضع التشغيل", tabindex: 0 }, bars.map(v => h("i", { style: `height:${Math.round(v * 100)}%` })));
  const speed = h("button", { type: "button", class: "voice-speed", hidden: true }, "1x");
  const paint = () => {
    const p = audio && audio.duration ? audio.currentTime / audio.duration : 0, n = Math.round(p * bars.length);
    [...wave.children].forEach((el, i) => el.classList.toggle("on", i < n));
    dur.textContent = audio && !audio.paused ? fmtDur(audio.currentTime * 1000) : fmtDur((audio?.duration ? audio.duration * 1000 : att.durationMs));
  };
  const ensure = async () => {
    if (audio) return audio; if (loading) return null; loading = true;
    try { audio = new Audio(await mediaBlobUrl(att.url)); audio.preload = "auto"; audio.playbackRate = rate; }
    catch { toast("تعذر تحميل الرسالة الصوتية", "err"); loading = false; return null; }
    audio.addEventListener("timeupdate", paint); audio.addEventListener("ended", () => { play.replaceChildren(icon("play", 18)); audio.currentTime = 0; speed.hidden = true; paint(); });
    audio.addEventListener("pause", () => play.replaceChildren(icon("play", 18))); audio.addEventListener("play", () => { play.replaceChildren(icon("pause", 18)); speed.hidden = false; document.dispatchEvent(new CustomEvent("golden:voice", { detail: audio })); });
    loading = false; return audio;
  };
  document.addEventListener("golden:voice", e => { if (audio && e.detail !== audio && !audio.paused) audio.pause(); });
  play.addEventListener("click", async () => { const a = await ensure(); if (!a) return; a.paused ? a.play().catch(() => toast("تعذر تشغيل الصوت", "err")) : a.pause(); });
  speed.addEventListener("click", async () => { rate = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1; speed.textContent = `${rate}x`; if (audio) audio.playbackRate = rate; });
  wave.addEventListener("click", async e => { const a = await ensure(); if (!a) return; const r = wave.getBoundingClientRect(); const frac = 1 - (e.clientX - r.left) / r.width; const go = () => { a.currentTime = Math.max(0, Math.min(1, frac)) * a.duration; paint(); }; a.duration ? go() : a.addEventListener("loadedmetadata", go, { once: true }); });
  return h("div", { class: `voice ${own ? "own" : ""}` }, play, h("div", { class: "voice-body" }, wave, h("div", { class: "voice-meta" }, dur, speed)));
}

/* ───────── مساحة المحادثات ───────── */
function workspace(root, user, { embedded = false } = {}) {
  const S = { conversations: [], contacts: [], active: null, messages: [], hasMore: false, filter: "all", q: "", selected: new Set(), replyTo: null, editing: null, typing: new Map(), drafts: new Map(), unreadAnchor: 0, loading: false, searchHits: null, highlight: 0, seq: 0, info: null };
  const refs = {};
  let disposed = false, composerApi = null;
  const aliveTimers = [];
  const byId = id => S.conversations.find(c => Number(c.id) === Number(id));
  const active = () => byId(S.active);
  const ownMsg = m => Number(m.senderId) === Number(user.id);

  /* ───── القائمة الجانبية ───── */
  const listBox = h("div", { class: "chat-list", role: "list" });
  const searchInput = h("input", { type: "search", placeholder: "ابحث في المحادثات والرسائل", "aria-label": "بحث", class: "chat-search-input" });
  const filterBar = h("div", { class: "chat-filters" });
  const sidebar = h("aside", { class: "chat-sidebar" },
    h("header", { class: "chat-sidebar-head" }, h("b", null, "المحادثات"), h("span", { class: "grow" }),
      h("button", { class: "icon-btn", title: "محادثة جديدة", "aria-label": "محادثة جديدة", onClick: newChat }, icon("chat", 20)),
      h("button", { class: "icon-btn", title: "مجموعة جديدة", "aria-label": "مجموعة جديدة", onClick: createGroup }, icon("userplus", 20))),
    h("div", { class: "chat-search" }, icon("search", 16), searchInput), filterBar, listBox);
  const thread = h("section", { class: "chat-main" });
  const layout = h("div", { class: "chat-layout" }, sidebar, thread);
  root.replaceChildren(layout);

  let searchTimer;
  searchInput.addEventListener("input", () => { clearTimeout(searchTimer); S.q = searchInput.value.trim(); drawList(); searchTimer = setTimeout(async () => { if (S.q.length >= 2) { try { S.searchHits = await api("GET", `/api/chat/search?q=${encodeURIComponent(S.q)}`); } catch { S.searchHits = []; } } else S.searchHits = null; drawList(); }, 300); });

  function drawFilters() {
    const unread = S.conversations.filter(c => c.unread > 0).length;
    filterBar.replaceChildren(...[["all", "الكل"], ["unread", unread ? `غير مقروء (${fmtNum(unread)})` : "غير مقروء"], ["groups", "المجموعات"]].map(([k, l]) => h("button", { class: `chip ${S.filter === k ? "on" : ""}`, type: "button", onClick: () => { S.filter = k; drawList(); } }, l)));
  }
  function convRow(c) {
    const preview = c.last ? [c.last.own && c.last.status ? ticks(c.last.status) : null, c.kind === "group" && !c.last.own && c.last.type !== "system" ? h("span", { class: "who" }, `${c.last.senderName.split(" ")[0]}: `) : null, c.last.text] : "ابدأ المحادثة";
    const typing = S.typing.get(c.id);
    return h("button", { class: `chat-contact ${Number(S.active) === Number(c.id) ? "active" : ""}`, role: "listitem", onClick: () => openConversation(c.id) },
      convAvatar(c),
      h("span", { class: "chat-contact-copy" }, h("span", { class: "row1" }, h("b", null, c.title), h("time", { class: c.unread ? "has-unread" : "" }, c.last ? listTime(c.last.sentAt) : "")),
        h("span", { class: "row2" }, h("small", { class: typing ? "typing" : "" }, typing ? "يكتب الآن…" : preview), h("span", { class: "badges" }, c.muted && h("i", { class: "mini", title: "مكتومة" }, icon("mute", 13)), c.pinned && h("i", { class: "mini", title: "مثبتة" }, icon("pinned", 13)), c.unread > 0 && h("span", { class: `chat-unread ${c.muted ? "muted" : ""}` }, fmtNum(c.unread))))));
  }
  function drawList() {
    drawFilters();
    const term = S.q.toLowerCase();
    let items = S.conversations.filter(c => (S.filter === "unread" ? c.unread > 0 : S.filter === "groups" ? c.kind === "group" : true) && (!term || c.title.toLowerCase().includes(term)));
    const nodes = items.map(convRow);
    if (term) {
      const have = new Set(S.conversations.filter(c => c.kind === "direct").map(c => Number(c.peerId)));
      const people = S.contacts.filter(p => !have.has(Number(p.id)) && p.displayName.toLowerCase().includes(term));
      if (people.length) nodes.push(h("div", { class: "chat-section" }, "زملاء بدون محادثة"), ...people.map(p => h("button", { class: "chat-contact", role: "listitem", onClick: () => openDirect(p.id) }, personAvatar(p), h("span", { class: "chat-contact-copy" }, h("span", { class: "row1" }, h("b", null, p.displayName)), h("span", { class: "row2" }, h("small", null, ROLE[p.role] || "موظف"))))));
      if (S.searchHits?.length) nodes.push(h("div", { class: "chat-section" }, "نتائج في الرسائل"), ...S.searchHits.map(hit => h("button", { class: "chat-contact hit", role: "listitem", onClick: () => openConversation(hit.conversationId, hit.messageId) }, h("span", { class: "chat-contact-copy" }, h("span", { class: "row1" }, h("b", null, hit.title), h("time", null, listTime(hit.sentAt))), h("span", { class: "row2" }, h("small", null, `${hit.senderName}: ${hit.text}`))))));
    }
    listBox.replaceChildren(...(nodes.length ? nodes : [empty(term ? "لا نتائج" : S.filter === "all" ? "لا توجد محادثات بعد" : "لا شيء هنا", term ? "جرّب كلمة أخرى" : "ابدأ محادثة جديدة بالأيقونة أعلاه")]));
  }

  async function refreshConversations() {
    try { S.conversations = await api("GET", "/api/chat/conversations"); mutedConvs = new Set(S.conversations.filter(c => c.muted).map(c => Number(c.id))); }
    catch (e) { if (e.status !== 401) console.warn(e.message); return; }
    drawList(); if (S.active && !active()) { closeConversation(); } else if (S.active) drawHeader();
    refreshUnread();
  }
  const refreshSoon = (() => { let t; return () => { clearTimeout(t); t = setTimeout(refreshConversations, 250); }; })();

  async function openDirect(accountId) {
    try { const r = await api("POST", "/api/chat/direct", { accountId }); await refreshConversations(); await openConversation(r.id); }
    catch (e) { toast(e.message, "err"); }
  }
  function newChat() {
    let m; const q = h("input", { type: "search", placeholder: "ابحث عن زميل" });
    const list = h("div", { class: "pick-list" });
    const draw = () => list.replaceChildren(...S.contacts.filter(p => !q.value || p.displayName.includes(q.value)).map(p => h("button", { class: "chat-contact", type: "button", onClick: () => { m.close(); openDirect(p.id); } }, personAvatar(p), h("span", { class: "chat-contact-copy" }, h("span", { class: "row1" }, h("b", null, p.displayName)), h("span", { class: "row2" }, h("small", null, p.online ? "متصل الآن" : ROLE[p.role] || "موظف"))))));
    q.addEventListener("input", draw); draw();
    m = modal({ title: "محادثة جديدة", subtitle: "اختر زميلًا", body: h("div", { class: "group-form" }, q, list) });
  }
  function createGroup() {
    const title = h("input", { maxlength: 100, placeholder: "اسم المجموعة" }), desc = h("input", { maxlength: 300, placeholder: "وصف (اختياري)" }), picked = new Set();
    const q = h("input", { type: "search", placeholder: "ابحث عن زميل" }), chips = h("div", { class: "pick-chips" }), list = h("div", { class: "pick-list" });
    const draw = () => { chips.replaceChildren(...[...picked].map(id => { const p = S.contacts.find(x => x.id === id); return h("button", { type: "button", class: "chip on", onClick: () => { picked.delete(id); draw(); } }, `${p.displayName} ×`); })); list.replaceChildren(...S.contacts.filter(p => !q.value || p.displayName.includes(q.value)).map(p => h("label", { class: "check group-member" }, h("input", { type: "checkbox", checked: picked.has(p.id), onChange: e => { e.target.checked ? picked.add(p.id) : picked.delete(p.id); draw(); } }), personAvatar(p, "avatar mini"), h("span", null, h("b", null, p.displayName), h("small", null, ROLE[p.role] || "موظف"))))); };
    q.addEventListener("input", draw); draw();
    let m; const save = h("button", { class: "btn gold", onClick: async e => {
      if (!title.value.trim() || !picked.size) return toast("اكتب اسم المجموعة واختر عضوًا واحدًا على الأقل", "err");
      e.currentTarget.disabled = true;
      try { const r = await api("POST", "/api/chat/groups", { title: title.value, description: desc.value, memberIds: [...picked] }); m.close(); await refreshConversations(); await openConversation(r.id); }
      catch (error) { toast(error.message, "err"); e.currentTarget.disabled = false; }
    } }, "إنشاء المجموعة");
    m = modal({ title: "مجموعة جديدة", subtitle: "أضف زملاء العمل", body: h("div", { class: "group-form" }, field("اسم المجموعة", title), field("الوصف", desc), chips, q, list), footer: [h("button", { class: "btn ghost", onClick: () => m.close() }, "إلغاء"), save] });
  }

  /* ───── الرأس ───── */
  function statusText(c) {
    const typers = [...(S.typing.get(c.id)?.values() || [])].map(t => t.name);
    if (typers.length) return h("span", { class: "typing" }, c.kind === "group" ? `${typers.join("، ")} يكتب…` : "يكتب الآن…");
    if (c.kind === "direct") return h("span", { class: c.online ? "online-text" : "" }, lastSeen(c));
    return (c.memberNames || []).join("، ");
  }
  function drawHeader() {
    const c = active(); if (!c || !refs.head) return;
    if (S.selected.size) {
      const allOwn = [...S.selected].every(id => { const m = S.messages.find(x => x.id === id); return m && ownMsg(m); });
      refs.head.replaceChildren(h("button", { class: "icon-btn", type: "button", "aria-label": "إلغاء التحديد", onClick: clearSelection }, icon("x", 20)), h("b", { class: "sel-count" }, `${fmtNum(S.selected.size)} محددة`), h("span", { class: "grow" }),
        h("button", { class: "icon-btn", type: "button", title: "نسخ", onClick: () => copyMessages([...S.selected]) }, icon("copy", 20)),
        h("button", { class: "icon-btn", type: "button", title: "إعادة توجيه", onClick: () => forwardDialog([...S.selected]) }, icon("forward", 20)),
        h("button", { class: "icon-btn danger", type: "button", title: "حذف", onClick: () => deleteDialog([...S.selected], allOwn) }, icon("trash", 20)));
      refs.head.classList.add("selecting"); return;
    }
    refs.head.classList.remove("selecting");
    refs.head.replaceChildren(
      h("button", { class: "chat-back", type: "button", onClick: closeConversation, "aria-label": "العودة إلى المحادثات" }, icon("back", 20)),
      h("button", { class: "chat-head-id", type: "button", onClick: openInfo }, convAvatar(c), h("span", { class: "chat-head-copy" }, h("b", null, c.title), h("small", null, statusText(c)))),
      h("button", { class: "icon-btn", type: "button", title: "بحث في المحادثة", onClick: toggleThreadSearch }, icon("search", 20)),
      h("button", { class: "icon-btn", type: "button", title: "المزيد", onClick: e => headMenu(e.currentTarget) }, icon("more", 20)));
  }
  function headMenu(anchor) {
    const c = active();
    popup(anchor, [
      ["info", "معلومات المحادثة", openInfo], ["search", "بحث في المحادثة", toggleThreadSearch],
      ["pinned", c.pinned ? "إلغاء التثبيت" : "تثبيت المحادثة", () => prefs({ pinned: !c.pinned })], ["mute", c.muted ? "إلغاء الكتم" : "كتم الإشعارات", () => prefs({ muted: !c.muted })],
      ["trash", "مسح المحادثة (لدي فقط)", async () => { if (!confirm("مسح كل رسائل هذه المحادثة من عندك؟ لن يتأثر الطرف الآخر.")) return; try { await api("POST", `/api/chat/conversations/${c.id}/clear`, {}); S.messages = []; S.hasMore = false; drawMessages(); refreshConversations(); toast("تم مسح المحادثة"); } catch (e) { toast(e.message, "err"); } }],
    ]);
  }
  async function prefs(patch) { try { await api("PATCH", `/api/chat/conversations/${S.active}/prefs`, patch); await refreshConversations(); } catch (e) { toast(e.message, "err"); } }

  /* ───── قائمة منبثقة ───── */
  function popup(anchor, items, { x, y } = {}) {
    document.querySelectorAll(".chat-popup").forEach(n => n.remove());
    const menu = h("div", { class: "chat-popup", role: "menu" }, ...items.filter(Boolean).map(it => it.node || h("button", { type: "button", role: "menuitem", class: it[3] || "", onClick: () => { close(); it[2](); } }, icon(it[0], 17), it[1])));
    const close = () => { menu.remove(); document.removeEventListener("pointerdown", away, true); document.removeEventListener("keydown", key); };
    const away = e => { if (!menu.contains(e.target)) close(); }, key = e => { if (e.key === "Escape") close(); };
    document.body.append(menu);
    const rect = anchor?.getBoundingClientRect?.() || { left: x, right: x, top: y, bottom: y, width: 0 };
    const mw = menu.offsetWidth, mh = menu.offsetHeight;
    let left = x != null ? x - mw / 2 : rect.left + rect.width / 2 - mw / 2, top = (y ?? rect.bottom) + 6;
    left = Math.max(8, Math.min(innerWidth - mw - 8, left)); if (top + mh > innerHeight - 8) top = Math.max(8, (y ?? rect.top) - mh - 6);
    menu.style.cssText = `left:${left}px;top:${top}px`;
    setTimeout(() => { document.addEventListener("pointerdown", away, true); document.addEventListener("keydown", key); }, 0);
    return close;
  }

  /* ───── فتح وإغلاق المحادثة ───── */
  async function openConversation(id, around = 0) {
    saveDraft(); S.active = Number(id); activeConv = S.active; S.messages = []; S.hasMore = false; S.selected.clear(); S.replyTo = null; S.editing = null; S.highlight = around || 0; S.searchHits = null;
    const c = active(); S.unreadAnchor = c && c.unread > 0 ? Number(c.lastReadId || 0) : 0;
    buildThread(); drawList(); await loadMessages({ initial: true, around });
  }
  function closeConversation() { saveDraft(); S.active = null; activeConv = null; S.messages = []; S.selected.clear(); buildThread(); drawList(); }
  const saveDraft = () => { if (S.active && composerApi) S.drafts.set(S.active, composerApi.text()); };

  function buildThread() {
    composerApi = null; Object.keys(refs).forEach(k => delete refs[k]);
    layout.classList.toggle("has-active", !!S.active);
    if (!S.active) { thread.replaceChildren(h("div", { class: "chat-welcome" }, h("div", { class: "chat-welcome-mark" }, h("img", { src: "/logo.webp", alt: "" })), h("h3", null, "تواصل Golden"), h("p", null, "اختر محادثة من القائمة أو ابدأ محادثة جديدة مع أحد زملائك. الرسائل والوسائط والمستندات والتسجيلات الصوتية كلها هنا."))); return; }
    refs.head = h("header", { class: "chat-head" });
    refs.searchBar = h("div", { class: "chat-threadsearch", hidden: true });
    refs.messages = h("div", { class: "chat-messages", "aria-live": "polite" });
    refs.down = h("button", { class: "chat-down", type: "button", hidden: true, "aria-label": "إلى آخر الرسائل", onClick: () => scrollBottom(true) }, icon("arrowdown", 18), h("b", { hidden: true }));
    refs.replyBar = h("div", { class: "chat-replybar", hidden: true });
    refs.typingRow = h("div", { class: "chat-typingrow", hidden: true });
    const comp = composer(); composerApi = comp.api;
    refs.drop = h("div", { class: "chat-drop", hidden: true }, icon("upload", 34), h("b", null, "أفلت الملفات هنا لإرسالها"));
    thread.replaceChildren(refs.head, refs.searchBar, h("div", { class: "chat-stage" }, refs.messages, refs.down, refs.drop), refs.replyBar, comp.node);
    refs.messages.addEventListener("scroll", onScroll, { passive: true });
    ["dragenter", "dragover"].forEach(ev => thread.addEventListener(ev, e => { if (e.dataTransfer?.types?.includes("Files")) { e.preventDefault(); refs.drop.hidden = false; } }));
    thread.addEventListener("dragleave", e => { if (e.target === refs.drop) refs.drop.hidden = true; });
    thread.addEventListener("drop", e => { if (e.dataTransfer?.files?.length) { e.preventDefault(); refs.drop.hidden = true; comp.api.addFiles([...e.dataTransfer.files]); } });
    drawHeader(); drawReplyBar();
    comp.api.setText(S.drafts.get(S.active) || "");
  }

  /* ───── الرسائل ───── */
  const near = () => refs.messages && refs.messages.scrollHeight - refs.messages.scrollTop - refs.messages.clientHeight < 140;
  function scrollBottom(smooth) { if (!refs.messages) return; refs.messages.scrollTo({ top: refs.messages.scrollHeight, behavior: smooth ? "smooth" : "auto" }); refs.down.hidden = true; refs.down.querySelector("b").hidden = true; newWhileAway = 0; }
  let newWhileAway = 0;
  function onScroll() {
    const box = refs.messages; if (!box) return;
    refs.down.hidden = near();
    if (near()) { refs.down.querySelector("b").hidden = true; newWhileAway = 0; markSeen(); }
    if (box.scrollTop < 60 && S.hasMore && !S.loading) loadOlder();
  }

  async function loadMessages({ initial = false, around = 0 } = {}) {
    if (!S.active) return; const convId = S.active;
    try {
      const qs = initial ? (around ? `?around=${around}` : "") : S.messages.length ? `?after=${lastServerId()}` : "";
      const items = await api("GET", `/api/chat/conversations/${convId}/messages${qs}`);
      if (Number(S.active) !== Number(convId)) return;
      if (initial) { S.messages = items; S.hasMore = items.length >= 60 && !around; if (around) S.hasMore = true; }
      else if (items.length) mergeMessages(items);
      const wasNear = initial || near();
      drawMessages(initial);
      if (initial) { if (around) jumpTo(around); else if (S.unreadAnchor) jumpToUnread(); else scrollBottom(false); }
      else if (items.length) { if (wasNear) scrollBottom(true); else { newWhileAway += items.filter(m => !ownMsg(m)).length; if (newWhileAway) { refs.down.hidden = false; const b = refs.down.querySelector("b"); b.hidden = false; b.textContent = fmtNum(newWhileAway); } } }
      markSeen();
    } catch (e) { if (e.status === 404) closeConversation(); else if (e.status !== 401) toast(e.message, "err"); }
  }
  const lastServerId = () => Math.max(0, ...S.messages.filter(m => !m.pending).map(m => m.id));
  function mergeMessages(items) {
    const map = new Map(S.messages.filter(m => !m.pending).map(m => [m.id, m]));
    items.forEach(m => map.set(m.id, m));
    S.messages = [...[...map.values()].sort((a, b) => a.id - b.id), ...S.messages.filter(m => m.pending)];
    if (S.messages.length > 400) S.messages = S.messages.slice(-400);
  }
  /** يجلب أحدث نافذة من الرسائل لتحديث الحالات والتفاعلات والمحذوف دون فقدان الأقدم */
  async function reloadTail() {
    if (!S.active) return; const convId = S.active;
    try {
      const items = await api("GET", `/api/chat/conversations/${convId}/messages?limit=${Math.min(100, Math.max(60, S.messages.length))}`);
      if (Number(S.active) !== convId) return;
      const firstId = items[0]?.id ?? Infinity, keepOlder = S.messages.filter(m => !m.pending && m.id < firstId);
      const wasNear = near(), added = items.filter(m => !S.messages.some(x => x.id === m.id));
      S.messages = [...keepOlder, ...items, ...S.messages.filter(m => m.pending)];
      drawMessages(); if (wasNear && added.length) scrollBottom(true); else if (added.some(m => !ownMsg(m))) { newWhileAway += added.filter(m => !ownMsg(m)).length; refs.down.hidden = false; const b = refs.down.querySelector("b"); b.hidden = false; b.textContent = fmtNum(newWhileAway); }
      markSeen();
    } catch {}
  }
  async function loadOlder() {
    S.loading = true; const box = refs.messages, first = S.messages.find(m => !m.pending)?.id;
    try {
      const items = await api("GET", `/api/chat/conversations/${S.active}/messages?before=${first}`);
      S.hasMore = items.length >= 60; if (!items.length) return;
      const prevH = box.scrollHeight, prevTop = box.scrollTop; mergeMessages(items); drawMessages(); box.scrollTop = prevTop + (box.scrollHeight - prevH);
    } catch (e) { toast(e.message, "err"); } finally { S.loading = false; }
  }
  let seenTimer;
  function markSeen() {
    if (!S.active || document.visibilityState !== "visible") return; clearTimeout(seenTimer);
    seenTimer = setTimeout(async () => { const c = active(); if (!c) return; try { await api("POST", `/api/chat/conversations/${c.id}/seen`, {}); c.unread = 0; drawList(); refreshUnread(); } catch {} }, 350);
  }
  function jumpTo(id) {
    const node = refs.messages.querySelector(`[data-mid="${id}"]`); if (!node) return scrollBottom(false);
    node.scrollIntoView({ block: "center" }); node.classList.add("flash"); setTimeout(() => node.classList.remove("flash"), 1800);
  }
  function jumpToUnread() { const node = refs.messages.querySelector(".unread-divider"); if (node) node.scrollIntoView({ block: "center" }); else scrollBottom(false); }

  const nodeCache = new Map();    // id -> { sig, node }
  function sigOf(m) { return JSON.stringify([m.status, m.isDeleted, m.edited, m.body, m.reactions, m.replyTo?.text, m.pending, m.failed, S.selected.has(m.id), S.selected.size > 0, S.highlight === m.id, m.attachment?.url]); }
  function drawMessages() {
    if (!refs.messages) return;
    const nodes = []; let prevDay = "", prevSender = 0, dividerDone = false; const seen = new Set();
    if (S.hasMore) nodes.push(h("div", { class: "chat-more" }, h("span", { class: "spinner sm" })));
    if (!S.messages.length) nodes.push(empty("لا رسائل بعد", "ابدأ الحديث الآن"));
    for (const m of S.messages) {
      const k = m.sentAt ? dayKey(m.sentAt) : "pending";
      if (m.sentAt && k !== prevDay) { prevDay = k; prevSender = 0; nodes.push(h("div", { class: "chat-day" }, h("span", null, dayLabel(m.sentAt)))); }
      if (!dividerDone && S.unreadAnchor && m.id > S.unreadAnchor && !ownMsg(m) && !m.pending) { dividerDone = true; nodes.push(h("div", { class: "unread-divider" }, h("span", null, "رسائل غير مقروءة"))); }
      const key = m.pending ? `p${m.tempId}` : m.id; seen.add(key);
      const grouped = m.kind !== "system" && prevSender === m.senderId && !m.pending === !m.pending; prevSender = m.kind === "system" ? 0 : m.senderId;
      const sig = sigOf(m) + grouped; let entry = nodeCache.get(key);
      if (!entry || entry.sig !== sig) { entry = { sig, node: messageNode(m, grouped) }; nodeCache.set(key, entry); }
      nodes.push(entry.node);
    }
    for (const key of nodeCache.keys()) if (!seen.has(key)) nodeCache.delete(key);
    syncChildren(refs.messages, nodes);
  }

  function replyQuote(r, own) {
    return h("button", { type: "button", class: `reply-quote ${own ? "own" : ""}`, style: `--who:${colorFor(r.senderId)}`, onClick: () => { if (S.messages.some(m => m.id === r.id)) jumpTo(r.id); else openConversation(S.active, r.id); } },
      h("b", null, Number(r.senderId) === Number(user.id) ? "أنت" : r.senderName), h("span", null, r.isDeleted ? "تم حذف هذه الرسالة" : r.text));
  }
  function mediaNode(m) {
    const a = m.attachment; if (!a) return null;
    if (m.pending && a.local) {
      if (a.type === "image") return h("div", { class: "media-wrap pending" }, h("img", { src: a.local, alt: "" }), h("span", { class: "spinner sm" }));
      if (a.type === "video") return h("div", { class: "media-wrap pending video" }, h("video", { src: a.local, muted: true, preload: "metadata" }), h("span", { class: "spinner sm" }));
    }
    if (a.type === "image") { const img = h("img", { src: a.url, alt: a.name || "صورة", loading: "lazy" }); return h("button", { class: "media-wrap", type: "button", onClick: () => viewer(m.id) }, img); }
    if (a.type === "video") return h("button", { class: "media-wrap video", type: "button", onClick: () => viewer(m.id) }, h("video", { src: a.url, muted: true, playsinline: true, preload: "metadata" }), h("span", { class: "play-badge" }, icon("play", 22)), a.durationMs ? h("small", { class: "vdur" }, fmtDur(a.durationMs)) : null);
    if (a.type === "audio") return m.pending ? h("div", { class: "voice pending" }, h("span", { class: "spinner sm" }), h("span", null, "جارٍ إرسال التسجيل…")) : voicePlayer(a, m.id, ownMsg(m));
    const ext = (a.name || "").split(".").pop().toUpperCase().slice(0, 4);
    return h("a", { class: "doc-card", href: "#", onClick: async e => { e.preventDefault(); if (m.pending) return; try { await downloadApi(`${a.url}?download=1`, a.name || "file"); } catch { toast("تعذر تنزيل الملف", "err"); } } }, h("span", { class: "doc-ico" }, icon("file", 22), h("small", null, ext)), h("span", { class: "doc-meta" }, h("b", null, a.name || "مستند"), h("small", null, fmtSize(a.size))), icon("download", 18));
  }
  function messageNode(m, grouped) {
    if (m.kind === "system") return h("div", { class: "chat-system", "data-mid": m.id }, h("span", null, m.body));
    const own = ownMsg(m), group = active()?.kind === "group", status = m.pending ? (m.failed ? "failed" : "sending") : m.status;
    const selected = S.selected.has(m.id), selecting = S.selected.size > 0;
    const body = m.isDeleted ? h("p", { class: "deleted-label" }, icon("mute", 14), own ? "لقد حذفت هذه الرسالة" : "تم حذف هذه الرسالة")
      : [m.forwarded && h("small", { class: "fwd" }, icon("forward", 12), "رسالة موجّهة"), m.replyTo && replyQuote(m.replyTo, own), mediaNode(m), m.body && h("p", { class: "msg-text" }, linkify(m.body))];
    const meta = h("footer", null, m.edited && h("em", null, "معدّلة"), m.sentAt ? h("time", null, clock(m.sentAt)) : h("time", null, clock(new Date().toISOString())), own && !m.isDeleted ? ticks(status) : null);
    const reactions = m.reactions?.length ? h("div", { class: "reactions" }, m.reactions.map(r => h("button", { type: "button", class: `reaction ${r.mine ? "mine" : ""}`, title: r.names.join("، "), onClick: e => { e.stopPropagation(); react(m, r.emoji); } }, r.emoji, r.count > 1 && h("b", null, fmtNum(r.count))))) : null;
    const bubble = h("div", { class: "chat-bubble" }, group && !own && !grouped && h("small", { class: "chat-sender", style: `color:${colorFor(m.senderId)}` }, m.senderName), body, meta,
      !m.isDeleted && !m.pending && h("button", { class: "msg-chevron", type: "button", "aria-label": "خيارات الرسالة", onClick: e => { e.stopPropagation(); messageMenu(m, e.currentTarget); } }, icon("chev", 16)),
      m.failed && h("div", { class: "failed-bar" }, h("span", null, "فشل الإرسال"), h("button", { type: "button", onClick: () => retrySend(m) }, "إعادة المحاولة"), h("button", { type: "button", onClick: () => discardPending(m) }, "حذف")));
    const node = h("article", { class: `chat-message ${own ? "own" : ""} ${m.isDeleted ? "deleted" : ""} ${grouped ? "grouped" : ""} ${selected ? "selected" : ""} ${selecting ? "selecting" : ""} ${S.highlight === m.id ? "flash" : ""}`, "data-mid": m.id || "" },
      selecting && !m.pending && h("span", { class: `sel-box ${selected ? "on" : ""}`, "aria-hidden": "true" }, selected ? icon("check", 14) : null), h("div", { class: "bubble-col" }, bubble, reactions));
    node.addEventListener("click", () => { if (S.selected.size && !m.pending) toggleSelect(m.id); });
    node.addEventListener("contextmenu", e => { if (m.pending || m.isDeleted) return; e.preventDefault(); messageMenu(m, null, e.clientX, e.clientY); });
    let pressTimer, moved = false;
    node.addEventListener("touchstart", e => { if (m.pending || m.isDeleted) return; moved = false; pressTimer = setTimeout(() => { if (!moved) { navigator.vibrate?.(15); S.selected.size ? toggleSelect(m.id) : (S.selected.add(m.id), refreshSelection()); } }, 450); }, { passive: true });
    node.addEventListener("touchmove", () => { moved = true; clearTimeout(pressTimer); }, { passive: true }); node.addEventListener("touchend", () => clearTimeout(pressTimer));
    let startX = 0; node.addEventListener("touchstart", e => { startX = e.touches[0].clientX; }, { passive: true });
    node.addEventListener("touchend", e => { const dx = e.changedTouches[0].clientX - startX; if (!m.pending && !m.isDeleted && !S.selected.size && Math.abs(dx) > 70 && Math.abs(dx) < 220 && dx < 0 === false) startReply(m); }, { passive: true });
    return node;
  }
  const URL_RE = /(https?:\/\/[^\s<]+)/g;
  function linkify(text) { return text.split(URL_RE).map((part, i) => i % 2 ? h("a", { href: part, target: "_blank", rel: "noopener noreferrer", onClick: e => e.stopPropagation() }, part) : part); }

  /* ───── تحديد وإجراءات الرسالة ───── */
  function toggleSelect(id) { S.selected.has(id) ? S.selected.delete(id) : S.selected.add(id); refreshSelection(); }
  function clearSelection() { S.selected.clear(); refreshSelection(); }
  function refreshSelection() { drawHeader(); drawMessages(); }
  function messageMenu(m, anchor, x, y) {
    const own = ownMsg(m), canEdit = own && m.kind === "normal" && (m.body || m.attachment) && Date.now() - parseTs(m.sentAt) < EDIT_WINDOW && m.attachment?.type !== "audio";
    const quick = { node: h("div", { class: "quick-reacts" }, QUICK_REACTIONS.map(e => h("button", { type: "button", onClick: ev => { ev.stopPropagation(); document.querySelectorAll(".chat-popup").forEach(n => n.remove()); react(m, e); } }, e)), h("button", { type: "button", class: "more-react", title: "المزيد", onClick: ev => { ev.stopPropagation(); document.querySelectorAll(".chat-popup").forEach(n => n.remove()); emojiPickerFor(m); } }, icon("plus", 16))) };
    popup(anchor, [quick, ["reply", "رد", () => startReply(m)], m.body && ["copy", "نسخ", () => copyMessages([m.id])], canEdit && ["edit", "تعديل", () => startEdit(m)], ["forward", "إعادة توجيه", () => forwardDialog([m.id])], own && ["info", "معلومات الرسالة", () => messageInfo(m)], ["select", "تحديد", () => { S.selected.add(m.id); refreshSelection(); }], ["trash", "حذف", () => deleteDialog([m.id], own), "danger"]], { x, y });
  }
  function emojiPickerFor(m) {
    let md; const grid = h("div", { class: "emoji-grid big" }, Object.values(EMOJI).flat().map(e => h("button", { type: "button", onClick: () => { md.close(); react(m, e); } }, e)));
    md = modal({ title: "اختر تفاعلًا", body: grid });
  }
  async function react(m, emoji) { try { await api("POST", `/api/chat/messages/${m.id}/react`, { emoji }); await reloadTail(); } catch (e) { toast(e.message, "err"); } }
  async function copyMessages(ids) {
    const text = ids.map(id => S.messages.find(m => m.id === id)).filter(m => m?.body).map(m => ids.length > 1 ? `${m.senderName}: ${m.body}` : m.body).join("\n");
    try { await navigator.clipboard.writeText(text); toast("تم النسخ"); } catch { const t = h("textarea", { style: "position:fixed;opacity:0" }, text); document.body.append(t); t.select(); try { document.execCommand("copy"); toast("تم النسخ"); } catch { toast("تعذر النسخ", "err"); } t.remove(); }
    clearSelection();
  }
  function startReply(m) { S.editing = null; S.replyTo = { id: m.id, senderId: m.senderId, senderName: m.senderName, text: m.body || typeLabel(m.attachment?.type), type: m.attachment?.type }; drawReplyBar(); composerApi?.focus(); }
  function startEdit(m) { S.replyTo = null; S.editing = m; drawReplyBar(); composerApi?.setText(m.body || ""); composerApi?.focus(); }
  function drawReplyBar() {
    if (!refs.replyBar) return;
    if (S.editing) { refs.replyBar.hidden = false; refs.replyBar.replaceChildren(h("div", { class: "rb-body" }, h("b", null, "تعديل الرسالة"), h("span", null, S.editing.body)), h("button", { class: "icon-btn", type: "button", "aria-label": "إلغاء", onClick: () => { S.editing = null; composerApi.setText(""); drawReplyBar(); } }, icon("x", 18))); return; }
    if (!S.replyTo) { refs.replyBar.hidden = true; refs.replyBar.replaceChildren(); return; }
    refs.replyBar.hidden = false;
    refs.replyBar.replaceChildren(h("div", { class: "rb-body", style: `--who:${colorFor(S.replyTo.senderId)}` }, h("b", null, Number(S.replyTo.senderId) === Number(user.id) ? "أنت" : S.replyTo.senderName), h("span", null, S.replyTo.text)), h("button", { class: "icon-btn", type: "button", "aria-label": "إلغاء الرد", onClick: () => { S.replyTo = null; drawReplyBar(); } }, icon("x", 18)));
  }
  function deleteDialog(ids, allOwn) {
    let md; const run = async scope => { md.close(); try { await api("POST", "/api/chat/messages/delete", { messageIds: ids, scope }); S.selected.clear(); drawHeader(); await reloadTail(); if (scope === "me") S.messages = S.messages.filter(m => !ids.includes(m.id)); drawMessages(); refreshSoon(); toast(scope === "all" ? "تم الحذف لدى الجميع" : "تم الحذف من عندك"); } catch (e) { toast(e.message, "err"); } };
    md = modal({ title: ids.length > 1 ? `حذف ${fmtNum(ids.length)} رسالة؟` : "حذف الرسالة؟", body: h("div", { class: "delete-choices" }, allOwn && h("button", { class: "btn danger block", type: "button", onClick: () => run("all") }, "حذف لدى الجميع"), h("button", { class: "btn block", type: "button", onClick: () => run("me") }, "حذف لدي فقط"), h("button", { class: "btn ghost block", type: "button", onClick: () => md.close() }, "إلغاء"), !allOwn && h("small", { class: "muted" }, "الحذف لدى الجميع متاح لرسائلك أنت فقط.")) });
  }
  async function messageInfo(m) {
    try {
      const info = await api("GET", `/api/chat/messages/${m.id}/info`);
      const sect = (title, list, ico) => list.length ? h("div", { class: "info-sect" }, h("h4", null, ico, title), list.map(p => h("div", { class: "info-row" }, avatar(p, "avatar mini"), h("span", null, p.displayName)))) : null;
      modal({ title: "معلومات الرسالة", body: h("div", null, h("div", { class: "info-msg" }, h("p", null, m.body || typeLabel(m.attachment?.type)), h("small", null, `أُرسلت ${clock(info.sentAt)} · ${dayLabel(info.sentAt)}`)), sect("قرأها", info.read, ticks("read")), sect("وصلت إلى", info.delivered, ticks("delivered")), sect("لم تصل بعد", info.pending, ticks("sent"))) });
    } catch (e) { toast(e.message, "err"); }
  }
  function forwardDialog(ids) {
    const picked = new Set(), people = new Set(); let md;
    const q = h("input", { type: "search", placeholder: "ابحث" }), list = h("div", { class: "pick-list" });
    const have = new Set(S.conversations.filter(c => c.kind === "direct").map(c => Number(c.peerId)));
    const draw = () => { const t = q.value; list.replaceChildren(...S.conversations.filter(c => !t || c.title.includes(t)).map(c => h("label", { class: "check group-member" }, h("input", { type: "checkbox", checked: picked.has(c.id), onChange: e => e.target.checked ? picked.add(c.id) : picked.delete(c.id) }), convAvatar(c, "avatar mini"), h("span", null, h("b", null, c.title)))), ...S.contacts.filter(p => !have.has(Number(p.id)) && (!t || p.displayName.includes(t))).map(p => h("label", { class: "check group-member" }, h("input", { type: "checkbox", checked: people.has(p.id), onChange: e => e.target.checked ? people.add(p.id) : people.delete(p.id) }), personAvatar(p, "avatar mini"), h("span", null, h("b", null, p.displayName), h("small", null, ROLE[p.role] || ""))))); };
    q.addEventListener("input", draw); draw();
    const send = h("button", { class: "btn gold", type: "button", onClick: async e => {
      if (!picked.size && !people.size) return toast("اختر محادثة واحدة على الأقل", "err");
      e.currentTarget.disabled = true;
      try { const targets = [...picked]; for (const id of people) targets.push((await api("POST", "/api/chat/direct", { accountId: id })).id); await api("POST", "/api/chat/forward", { messageIds: ids, conversationIds: targets }); md.close(); clearSelection(); await refreshConversations(); await reloadTail(); toast("تمت إعادة التوجيه"); }
      catch (err) { toast(err.message, "err"); e.currentTarget.disabled = false; }
    } }, "إرسال");
    md = modal({ title: "إعادة توجيه إلى…", body: h("div", { class: "group-form" }, q, list), footer: [h("button", { class: "btn ghost", onClick: () => md.close() }, "إلغاء"), send] });
  }

  /* ───── عارض الصور والفيديو ───── */
  function viewer(startId) {
    const media = S.messages.filter(m => m.attachment && (m.attachment.type === "image" || m.attachment.type === "video") && !m.pending);
    let idx = Math.max(0, media.findIndex(m => m.id === startId));
    const stage = h("div", { class: "lb-stage" }), cap = h("div", { class: "lb-cap" }), count = h("small", { class: "lb-count" });
    const box = h("div", { class: "chat-lightbox", role: "dialog", "aria-modal": "true", "aria-label": "عارض الوسائط" },
      h("div", { class: "lb-top" }, h("button", { class: "lb-btn", type: "button", "aria-label": "إغلاق", onClick: close }, icon("x", 22)), count, h("span", { class: "grow" }), h("button", { class: "lb-btn", type: "button", "aria-label": "تنزيل", onClick: download }, icon("download", 20))),
      h("button", { class: "lb-nav prev", type: "button", "aria-label": "السابق", onClick: () => go(-1) }, icon("back", 26)), stage, h("button", { class: "lb-nav next", type: "button", "aria-label": "التالي", onClick: () => go(1) }, icon("back", 26)), cap);
    function show() {
      const m = media[idx]; if (!m) return close();
      const a = m.attachment; stage.replaceChildren(a.type === "image" ? h("img", { src: a.url, alt: a.name || "" }) : h("video", { src: a.url, controls: true, autoplay: true, playsinline: true }));
      cap.textContent = [m.senderName, clock(m.sentAt), m.body].filter(Boolean).join(" · "); count.textContent = `${fmtNum(idx + 1)} / ${fmtNum(media.length)}`;
      box.querySelector(".prev").hidden = idx >= media.length - 1; box.querySelector(".next").hidden = idx <= 0;
    }
    const go = d => { const n = idx - d; if (n >= 0 && n < media.length) { idx = n; show(); } };
    async function download() { const m = media[idx]; try { await downloadApi(`${m.attachment.url}?download=1`, m.attachment.name || "media"); } catch { toast("تعذر التنزيل", "err"); } }
    const key = e => { if (e.key === "Escape") close(); else if (e.key === "ArrowRight") go(-1) || 0; else if (e.key === "ArrowLeft") go(1); };
    function close() { box.remove(); document.removeEventListener("keydown", key); }
    box.addEventListener("click", e => { if (e.target === box || e.target === stage) close(); });
    document.addEventListener("keydown", key); document.body.append(box); show();
  }

  /* ───── معلومات المحادثة / المجموعة ───── */
  async function openInfo() {
    const c = active(); if (!c) return;
    let info; try { info = await api("GET", `/api/chat/conversations/${c.id}`); } catch (e) { return toast(e.message, "err"); }
    const body = h("div", { class: "chat-info" }); let md;
    const render = () => {
      const admin = info.myRole === "admin", peer = info.kind === "direct" ? info.members.find(x => Number(x.id) !== Number(user.id)) : null;
      const head = info.kind === "direct" ? h("div", { class: "info-head" }, personAvatar(peer, "avatar xl"), h("h3", null, peer.displayName), h("small", null, ROLE[peer.role] || ""), h("small", { class: peer.online ? "online-text" : "" }, lastSeen(peer)))
        : h("div", { class: "info-head" }, h("div", { class: "avatar-edit" }, info.avatarUrl ? avatar({ displayName: info.title, avatarUrl: info.avatarUrl }, "avatar xl") : h("span", { class: "avatar xl group-avatar" }, icon("users", 34)), admin && h("button", { class: "icon-btn camera", type: "button", title: "تغيير صورة المجموعة", onClick: changeGroupPhoto }, icon("camera", 16))),
          h("h3", null, info.title, admin && h("button", { class: "icon-btn", type: "button", title: "تعديل الاسم والوصف", onClick: editGroup }, icon("edit", 16))), h("small", null, `مجموعة · ${fmtNum(info.members.length)} أعضاء`), info.description && h("p", { class: "info-desc" }, info.description));
      const media = info.media.filter(m => m.type === "image" || m.type === "video");
      body.replaceChildren(head,
        h("div", { class: "info-actions" }, h("button", { class: "btn", type: "button", onClick: () => { md.close(); toggleThreadSearch(); } }, icon("search", 16), "بحث"), h("button", { class: "btn", type: "button", onClick: async () => { await prefs({ muted: !c.muted }); info.muted = !info.muted; render(); } }, icon("mute", 16), info.muted ? "إلغاء الكتم" : "كتم"), h("button", { class: "btn", type: "button", onClick: async () => { await prefs({ pinned: !c.pinned }); info.pinned = !info.pinned; render(); } }, icon("pinned", 16), info.pinned ? "إلغاء التثبيت" : "تثبيت")),
        media.length ? h("div", { class: "info-sect" }, h("h4", null, `الوسائط (${fmtNum(media.length)})`), h("div", { class: "media-grid" }, media.slice(0, 12).map(m => h("button", { type: "button", class: "mg-item", onClick: () => { md.close(); viewer(m.id); } }, m.type === "image" ? h("img", { src: m.url, alt: "" }) : h("video", { src: m.url, muted: true, preload: "metadata" }), m.type === "video" && h("span", { class: "play-badge sm" }, icon("play", 14)))))) : null,
        info.kind === "group" ? h("div", { class: "info-sect" }, h("h4", null, `الأعضاء (${fmtNum(info.members.length)})`, admin && h("button", { class: "btn sm", type: "button", onClick: addMembers }, icon("userplus", 14), "إضافة")),
          info.members.map(p => h("div", { class: "info-row member" }, personAvatar(p, "avatar mini"), h("span", { class: "grow" }, h("b", null, Number(p.id) === Number(user.id) ? "أنت" : p.displayName), h("small", null, ROLE[p.role] || "")), p.isAdmin && h("span", { class: "badge gold" }, "مشرف"),
            admin && Number(p.id) !== Number(user.id) && h("button", { class: "icon-btn", type: "button", title: p.isAdmin ? "إزالة الإشراف" : "ترقية لمشرف", onClick: async () => { try { await api("POST", `/api/chat/conversations/${info.id}/members/${p.id}/role`, { admin: !p.isAdmin }); await refresh(); } catch (e) { toast(e.message, "err"); } } }, icon("userplus", 16)),
            admin && Number(p.id) !== Number(user.id) && h("button", { class: "icon-btn danger", type: "button", title: "إزالة من المجموعة", onClick: async () => { if (!confirm(`إزالة ${p.displayName} من المجموعة؟`)) return; try { await api("DELETE", `/api/chat/conversations/${info.id}/members/${p.id}`); await refresh(); refreshConversations(); } catch (e) { toast(e.message, "err"); } } }, icon("x", 16)))),
          h("button", { class: "btn danger block", type: "button", onClick: async () => { if (!confirm("مغادرة هذه المجموعة؟")) return; try { await api("DELETE", `/api/chat/conversations/${info.id}/members/${user.id}`); md.close(); closeConversation(); refreshConversations(); } catch (e) { toast(e.message, "err"); } } }, "مغادرة المجموعة")) : null);
    };
    const refresh = async () => { info = await api("GET", `/api/chat/conversations/${c.id}`); render(); };
    function editGroup() {
      const t = h("input", { value: info.title, maxlength: 100 }), d = h("textarea", { maxlength: 300, rows: 3 }, info.description || ""); let m2;
      m2 = modal({ title: "تعديل المجموعة", body: h("div", { class: "group-form" }, field("اسم المجموعة", t), field("الوصف", d)), footer: [h("button", { class: "btn ghost", onClick: () => m2.close() }, "إلغاء"), h("button", { class: "btn gold", onClick: async () => { try { await api("PATCH", `/api/chat/conversations/${info.id}`, { title: t.value, description: d.value }); m2.close(); await refresh(); refreshConversations(); } catch (e) { toast(e.message, "err"); } } }, "حفظ")] });
    }
    function changeGroupPhoto() {
      const input = h("input", { type: "file", accept: "image/jpeg,image/png,image/webp", hidden: true });
      input.addEventListener("change", async () => { const f = input.files?.[0]; if (!f) return; try { const small = await compressImage(f); await api("POST", `/api/chat/conversations/${info.id}/avatar`, { imageBase64: await readAsDataUrl(small) }); await refresh(); refreshConversations(); toast("تم تحديث صورة المجموعة"); } catch (e) { toast(e.message, "err"); } });
      document.body.append(input); input.click(); setTimeout(() => input.remove(), 60_000);
    }
    function addMembers() {
      const existing = new Set(info.members.map(x => Number(x.id))), picked = new Set(); let m3;
      const list = h("div", { class: "pick-list" }, S.contacts.filter(p => !existing.has(Number(p.id))).map(p => h("label", { class: "check group-member" }, h("input", { type: "checkbox", onChange: e => e.target.checked ? picked.add(p.id) : picked.delete(p.id) }), personAvatar(p, "avatar mini"), h("span", null, h("b", null, p.displayName), h("small", null, ROLE[p.role] || "")))));
      m3 = modal({ title: "إضافة أعضاء", body: list.children.length ? list : empty("كل الزملاء في المجموعة"), footer: [h("button", { class: "btn ghost", onClick: () => m3.close() }, "إلغاء"), h("button", { class: "btn gold", onClick: async () => { if (!picked.size) return; try { await api("POST", `/api/chat/conversations/${info.id}/members`, { memberIds: [...picked] }); m3.close(); await refresh(); refreshConversations(); } catch (e) { toast(e.message, "err"); } } }, "إضافة")] });
    }
    render(); md = modal({ title: info.kind === "group" ? "معلومات المجموعة" : "معلومات الاتصال", side: true, body });
  }

  /* ───── البحث داخل المحادثة ───── */
  function toggleThreadSearch() {
    const bar = refs.searchBar; if (!bar) return;
    if (!bar.hidden) { bar.hidden = true; bar.replaceChildren(); return; }
    bar.hidden = false; const input = h("input", { type: "search", placeholder: "ابحث في هذه المحادثة", "aria-label": "بحث في المحادثة" }), results = h("div", { class: "ts-results" });
    let t; input.addEventListener("input", () => { clearTimeout(t); t = setTimeout(async () => { if (input.value.trim().length < 2) return results.replaceChildren(); try { const hits = await api("GET", `/api/chat/search?q=${encodeURIComponent(input.value.trim())}&conversationId=${S.active}`); results.replaceChildren(...(hits.length ? hits.map(hit => h("button", { type: "button", onClick: () => { bar.hidden = true; bar.replaceChildren(); S.messages.some(m => m.id === hit.messageId) ? (S.highlight = hit.messageId, drawMessages(), jumpTo(hit.messageId)) : openConversation(S.active, hit.messageId); } }, h("b", null, hit.senderName), h("span", null, hit.text), h("time", null, listTime(hit.sentAt)))) : [h("div", { class: "muted pad" }, "لا نتائج")])); } catch (e) { toast(e.message, "err"); } }, 300); });
    bar.replaceChildren(h("div", { class: "ts-row" }, icon("search", 16), input, h("button", { class: "icon-btn", type: "button", "aria-label": "إغلاق البحث", onClick: toggleThreadSearch }, icon("x", 18))), results); input.focus();
  }

  /* ───── الإرسال ───── */
  let tempSeq = 0;
  async function sendMessage({ text, file, replyTo, durationMs, local }) {
    const tempId = ++tempSeq, convId = S.active;
    const pending = { id: 0, tempId, pending: true, senderId: user.id, senderName: user.displayName, body: text || "", replyTo: replyTo ? { id: replyTo.id, senderId: replyTo.senderId, senderName: replyTo.senderName, text: replyTo.text } : null, attachment: file ? { type: file.type.startsWith("image/") ? "image" : file.type.startsWith("video/") ? "video" : file.type.startsWith("audio/") ? "audio" : "document", local, name: file.name, size: file.size, durationMs } : null, reactions: [], payload: { text, file, replyToId: replyTo?.id, durationMs, convId } };
    S.messages.push(pending); drawMessages(); scrollBottom(true);
    await transmit(pending);
  }
  async function transmit(p) {
    const { text, file, replyToId, durationMs, convId } = p.payload;
    try {
      const payload = { text: text || "", replyToId };
      if (file) { payload.attachmentData = await readAsDataUrl(file); payload.attachmentName = file.name; if (durationMs) payload.durationMs = durationMs; }
      await api("POST", `/api/chat/conversations/${convId}/messages`, payload);
      S.messages = S.messages.filter(m => m !== p); if (p.attachment?.local) URL.revokeObjectURL(p.attachment.local);
      if (Number(S.active) === Number(convId)) { await loadMessages(); scrollBottom(true); }
      refreshSoon();
    } catch (e) { p.failed = true; if (Number(S.active) === Number(convId)) drawMessages(); toast(e.message, "err"); }
  }
  const retrySend = p => { p.failed = false; drawMessages(); transmit(p); };
  const discardPending = p => { S.messages = S.messages.filter(m => m !== p); drawMessages(); };

  /* ───── شريط الكتابة ───── */
  function composer() {
    let recorder = null, stream = null, chunks = [], recTimer = null, recStart = 0, recCancelled = false, analyser = null, lastTypingPing = 0, emojiOpen = false;
    const text = h("textarea", { class: "chat-text", rows: 1, maxlength: 4000, placeholder: "اكتب رسالة", "aria-label": "اكتب رسالة" });
    const fileInput = h("input", { type: "file", multiple: true, accept: "image/*,video/mp4,video/webm,video/quicktime", hidden: true });
    const docInput = h("input", { type: "file", multiple: true, accept: ".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip", hidden: true });
    const camInput = h("input", { type: "file", accept: "image/*", capture: "environment", hidden: true });
    const sendBtn = h("button", { class: "chat-circle send", type: "button", "aria-label": "إرسال", title: "إرسال" }, icon("send", 20));
    const micBtn = h("button", { class: "chat-circle mic", type: "button", "aria-label": "تسجيل رسالة صوتية", title: "تسجيل رسالة صوتية" }, icon("mic", 21));
    const emojiBtn = h("button", { class: "icon-btn", type: "button", "aria-label": "إيموجي", title: "إيموجي" }, icon("smile", 22));
    const attachBtn = h("button", { class: "icon-btn", type: "button", "aria-label": "إرفاق", title: "إرفاق" }, icon("paperclip", 22));
    const emojiPanel = h("div", { class: "emoji-panel", hidden: true });
    const recUi = h("div", { class: "rec-ui", hidden: true });
    const row = h("div", { class: "chat-compose-line" }, emojiBtn, attachBtn, text, micBtn, sendBtn);
    const node = h("form", { class: "chat-compose", onSubmit: e => { e.preventDefault(); submit(); } }, emojiPanel, recUi, row, fileInput, docInput, camInput);

    const syncButtons = () => { const has = !!text.value.trim(); sendBtn.hidden = !has; micBtn.hidden = has || !!S.editing; };
    const grow = () => { text.style.height = "auto"; text.style.height = `${Math.min(140, text.scrollHeight)}px`; syncButtons(); };
    text.addEventListener("input", () => { grow(); if (Date.now() - lastTypingPing > 3000 && text.value.trim() && S.active && !S.editing) { lastTypingPing = Date.now(); api("POST", `/api/chat/conversations/${S.active}/typing`, {}).catch(() => {}); } });
    text.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !isTouch && !e.isComposing) { e.preventDefault(); submit(); } else if (e.key === "Escape") { if (S.editing) { S.editing = null; setText(""); drawReplyBar(); } else if (S.replyTo) { S.replyTo = null; drawReplyBar(); } } });
    text.addEventListener("paste", e => { const files = [...(e.clipboardData?.files || [])]; if (files.length) { e.preventDefault(); addFiles(files); } });
    sendBtn.addEventListener("click", () => submit());
    const setText = v => { text.value = v; grow(); };
    syncButtons();

    async function submit() {
      const value = text.value.trim(); if (!value) return;
      if (S.editing) {
        const m = S.editing; S.editing = null;
        try { await api("POST", `/api/chat/messages/${m.id}/edit`, { text: value }); setText(""); drawReplyBar(); await reloadTail(); } catch (e) { toast(e.message, "err"); S.editing = m; }
        return;
      }
      const replyTo = S.replyTo; S.replyTo = null; drawReplyBar(); setText(""); S.drafts.delete(S.active); closeEmoji();
      sendMessage({ text: value, replyTo });
    }

    /* إيموجي */
    function buildEmoji() {
      const tabs = Object.keys(EMOJI), grid = h("div", { class: "emoji-grid" });
      const show = k => { grid.replaceChildren(...EMOJI[k].map(e => h("button", { type: "button", onClick: () => insert(e) }, e))); tabBar.querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.k === k)); };
      const tabBar = h("div", { class: "emoji-tabs" }, tabs.map(k => h("button", { type: "button", "data-k": k, onClick: () => show(k) }, k)));
      emojiPanel.replaceChildren(tabBar, grid); show(tabs[0]);
    }
    function insert(e) { const s = text.selectionStart ?? text.value.length, en = text.selectionEnd ?? s; text.value = text.value.slice(0, s) + e + text.value.slice(en); text.selectionStart = text.selectionEnd = s + e.length; text.dispatchEvent(new Event("input")); if (!isTouch) text.focus(); }
    function closeEmoji() { emojiOpen = false; emojiPanel.hidden = true; }
    emojiBtn.addEventListener("click", () => { emojiOpen = !emojiOpen; if (emojiOpen && !emojiPanel.children.length) buildEmoji(); emojiPanel.hidden = !emojiOpen; });

    /* مرفقات */
    attachBtn.addEventListener("click", () => popup(attachBtn, [["image", "صور وفيديو", () => fileInput.click()], ["file", "مستند", () => docInput.click()], ["camera", "الكاميرا", () => camInput.click()], ["pin", "إرسال موقعي", () => {
      if (!navigator.geolocation) return toast("الموقع غير مدعوم على هذا الجهاز", "err");
      toast("جارٍ تحديد موقعك…");
      navigator.geolocation.getCurrentPosition(p => sendMessage({ text: `📍 موقعي الحالي\nhttps://www.google.com/maps?q=${p.coords.latitude.toFixed(6)},${p.coords.longitude.toFixed(6)}` }), () => toast("تعذر تحديد الموقع — فعّل صلاحية الموقع للتطبيق", "err"), { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 });
    }]]));
    [fileInput, docInput, camInput].forEach(inp => inp.addEventListener("change", () => { addFiles([...inp.files]); inp.value = ""; }));
    async function addFiles(files) {
      files = files.map(normalizeFile);
      const ok = [], rejected = [];
      for (const f of files) {
        const known = /^(image\/(jpeg|png|webp)|video\/(mp4|webm|quicktime)|application\/|text\/)/.test(f.type);
        if (!known) { rejected.push(`${f.name}: نوع غير مدعوم`); continue; }
        if (f.size > MAX_BYTES * 1.0 && !f.type.startsWith("image/")) { rejected.push(`${f.name}: أكبر من 24 ميجابايت`); continue; }
        ok.push(f);
      }
      if (rejected.length) toast(rejected.join(" · "), "err");
      if (ok.length) mediaPreview(ok.slice(0, 10));
    }
    function mediaPreview(files) {
      const items = files.map(f => ({ file: f, url: /^(image|video)\//.test(f.type) ? URL.createObjectURL(f) : null })); let cur = 0, md;
      const stage = h("div", { class: "mp-stage" }), strip = h("div", { class: "mp-strip" }), caption = h("input", { placeholder: "أضف تعليقًا…", maxlength: 1000, class: "mp-caption" });
      const draw = () => {
        const it = items[cur]; stage.replaceChildren(it.url ? (it.file.type.startsWith("image/") ? h("img", { src: it.url, alt: "" }) : h("video", { src: it.url, controls: true, playsinline: true })) : h("div", { class: "mp-doc" }, icon("file", 54), h("b", null, it.file.name), h("small", null, fmtSize(it.file.size))));
        strip.replaceChildren(...(items.length > 1 ? items.map((x, i) => h("button", { type: "button", class: `mp-thumb ${i === cur ? "on" : ""}`, onClick: () => { cur = i; draw(); } }, x.url && x.file.type.startsWith("image/") ? h("img", { src: x.url, alt: "" }) : h("span", null, icon(x.url ? "video" : "file", 20)))) : []));
      };
      const send = async () => {
        md.close(); const replyTo = S.replyTo; S.replyTo = null; drawReplyBar(); let first = true;
        for (const it of items) {
          let f = it.file; if (f.type.startsWith("image/")) f = await compressImage(f);
          else if (f.type.startsWith("video/") && f.size > 1.5 * 1024 * 1024) { toast("جاري ضغط الفيديو تلقائيًا…"); try { const r = await compressVideo(f); if (r.compressed) f = new File([r.blob], f.name.replace(/\.\w+$/, "") + ".webm", { type: r.blob.type.split(";")[0] || "video/webm" }); } catch { /* نرسل الأصلي */ } }
          if (f.size > MAX_BYTES) { toast(`${f.name}: أكبر من 24 ميجابايت`, "err"); continue; }
          sendMessage({ text: first ? caption.value.trim() : "", file: f, replyTo: first ? replyTo : null, local: it.url && f.type.startsWith("image/") ? URL.createObjectURL(f) : it.url }); first = false;
        }
      };
      md = modal({ title: items.length > 1 ? `إرسال ${fmtNum(items.length)} ملفات` : "إرسال ملف", body: h("div", { class: "media-preview" }, stage, strip, caption), footer: [h("button", { class: "btn ghost", onClick: () => md.close() }, "إلغاء"), h("button", { class: "btn gold", onClick: send }, icon("send", 16), "إرسال")], onClose: () => items.forEach(i => i.url && setTimeout(() => URL.revokeObjectURL(i.url), 60_000)) });
      caption.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); send(); } }); draw(); setTimeout(() => caption.focus(), 50);
    }

    /* تسجيل صوتي: ضغطة لبدء التسجيل، ثم إرسال أو إلغاء */
    const stopTracks = () => { stream?.getTracks().forEach(t => t.stop()); stream = null; analyser = null; };
    const resetRec = () => { clearInterval(recTimer); recTimer = null; recUi.hidden = true; recUi.replaceChildren(); row.hidden = false; stopTracks(); };
    async function startRecording() {
      if (recorder) return;
      try {
        if (!window.isSecureContext && location.hostname !== "localhost") throw Object.assign(new Error("يحتاج الميكروفون إلى اتصال آمن HTTPS"), { name: "Insecure" });
        if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw Object.assign(new Error("تسجيل الصوت غير مدعوم في هذا المتصفح"), { name: "NotSupportedError" });
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      } catch (error) {
        stopTracks(); toast(error.name === "NotAllowedError" || error.name === "PermissionDeniedError" ? "تم رفض إذن الميكروفون. اسمح بالميكروفون من إعدادات الموقع/التطبيق ثم أعد المحاولة." : error.name === "NotFoundError" ? "لا يوجد ميكروفون متصل بالجهاز" : error.message || "تعذر الوصول إلى الميكروفون", "err"); return;
      }
      const type = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find(t => MediaRecorder.isTypeSupported?.(t));
      recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined); chunks = []; recCancelled = false;
      recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      recorder.onstop = async () => {
        const mime = (recorder.mimeType || chunks[0]?.type || "audio/webm").split(";")[0], ms = Date.now() - recStart; recorder = null; resetRec();
        if (recCancelled || !chunks.length) return;
        if (ms < 700) return toast("اضغط وتحدث لفترة أطول قليلًا", "err");
        const ext = mime.includes("mp4") ? "m4a" : mime.includes("ogg") ? "ogg" : "webm", blob = new Blob(chunks, { type: mime });
        if (blob.size > MAX_BYTES) return toast("التسجيل أكبر من 24 ميجابايت", "err");
        const replyTo = S.replyTo; S.replyTo = null; drawReplyBar();
        sendMessage({ file: new File([blob], `voice-${Date.now()}.${ext}`, { type: mime }), durationMs: ms, replyTo });
      };
      try { const ctx = new (window.AudioContext || window.webkitAudioContext)(), src = ctx.createMediaStreamSource(stream); analyser = ctx.createAnalyser(); analyser.fftSize = 64; src.connect(analyser); } catch { analyser = null; }
      recorder.start(250); recStart = Date.now(); row.hidden = true; recUi.hidden = false;
      const bars = h("div", { class: "rec-bars" }, Array.from({ length: 24 }, () => h("i"))), time = h("b", { class: "rec-time" }, "0:00");
      recUi.replaceChildren(h("button", { class: "chat-circle cancel", type: "button", "aria-label": "إلغاء التسجيل", title: "إلغاء", onClick: () => { recCancelled = true; recorder?.stop(); } }, icon("trash", 20)), h("span", { class: "rec-dot" }), time, bars, h("button", { class: "chat-circle send", type: "button", "aria-label": "إرسال التسجيل", title: "إرسال", onClick: () => recorder?.stop() }, icon("send", 20)));
      const data = analyser ? new Uint8Array(analyser.frequencyBinCount) : null;
      recTimer = setInterval(() => { time.textContent = fmtDur(Date.now() - recStart); if (data) { analyser.getByteFrequencyData(data); [...bars.children].forEach((b, i) => { b.style.height = `${12 + (data[i % data.length] / 255) * 88}%`; }); } else [...bars.children].forEach(b => { b.style.height = `${15 + Math.random() * 70}%`; }); if (Date.now() - recStart > 15 * 60_000) recorder?.stop(); }, 120);
    }
    micBtn.addEventListener("click", startRecording);

    const api2 = { text: () => text.value, setText, focus: () => text.focus(), addFiles, dispose() { recCancelled = true; if (recorder?.state === "recording") recorder.stop(); else stopTracks(); clearInterval(recTimer); } };
    return { node, api: api2 };
  }

  /* ───── الأحداث اللحظية ───── */
  const onRealtime = e => {
    if (disposed) return; const ev = e.detail;
    switch (ev.type) {
      case "message": { const t = S.typing.get(ev.conversationId); if (t) { t.delete(ev.senderId); if (!t.size) S.typing.delete(ev.conversationId); } refreshSoon(); if (Number(ev.conversationId) === Number(S.active)) loadMessages(); break; }
      case "update": case "receipt": if (Number(ev.conversationId) === Number(S.active)) reloadTail(); refreshSoon(); break;
      case "conversation": refreshConversations(); break;
      case "typing": {
        const map = S.typing.get(ev.conversationId) || new Map(); clearTimeout(map.get(ev.accountId)?.t);
        map.set(ev.accountId, { name: (ev.name || "").split(" ")[0], t: setTimeout(() => { map.delete(ev.accountId); if (!map.size) S.typing.delete(ev.conversationId); drawList(); if (Number(ev.conversationId) === Number(S.active)) drawHeader(); }, 5500) });
        S.typing.set(ev.conversationId, map); drawList(); if (Number(ev.conversationId) === Number(S.active)) drawHeader(); break;
      }
      case "presence": {
        const apply = p => { if (Number(p.id) === Number(ev.accountId)) { p.online = ev.online; p.lastSeenAt = ev.lastSeenAt; } };
        S.contacts.forEach(apply); S.conversations.forEach(c => { if (Number(c.peerId) === Number(ev.accountId)) { c.online = ev.online; c.lastSeenAt = ev.lastSeenAt; } });
        drawList(); drawHeader(); break;
      }
    }
  };
  window.addEventListener("golden:chat", onRealtime);
  const onVisible = () => { if (document.visibilityState === "visible") { refreshConversations(); if (S.active) reloadTail(); } };
  document.addEventListener("visibilitychange", onVisible);
  const tick = setInterval(() => { if (!root.isConnected) return dispose(); if (document.visibilityState !== "visible") return; if (streamState !== "open") { refreshConversations(); if (S.active) loadMessages(); } else { drawHeader(); } }, 6000);
  const slow = setInterval(() => { if (root.isConnected && document.visibilityState === "visible") { refreshConversations(); api("GET", "/api/chat/contacts").then(c => { S.contacts = c; }).catch(() => {}); } }, 45000);
  function dispose() { disposed = true; clearInterval(tick); clearInterval(slow); window.removeEventListener("golden:chat", onRealtime); document.removeEventListener("visibilitychange", onVisible); composerApi?.dispose(); activeConv = null; document.querySelectorAll(".chat-popup").forEach(n => n.remove()); }
  const escClose = e => { if (e.key === "Escape" && S.selected.size) clearSelection(); };
  document.addEventListener("keydown", escClose);

  buildThread(); drawList();
  refreshConversations();
  api("GET", "/api/chat/contacts").then(c => { S.contacts = c; drawList(); }).catch(e => toast(e.message, "err"));
  return { dispose, open: openConversation };
}

export function chat(root, user) { return workspace(root, user); }
export function openChat(user) {
  const body = h("div", { class: "chat-dialog-body" }); let ws;
  const m = modal({ title: "محادثات الفريق", subtitle: "Golden · الزملاء والمدير", wide: true, body, onClose: () => ws?.dispose() });
  m.box.classList.add("chat-dialog"); ws = workspace(body, user, { embedded: true }); return m;
}
