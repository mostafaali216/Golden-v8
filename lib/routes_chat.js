import { randomBytes } from "node:crypto";
import { HttpError, bad, notFound, forbidden, need, str, intId } from "./util.js";
import { sendBytes } from "./http.js";

/* أنواع الوسائط المسموحة. الصور/الفيديو/الصوت تُعرض داخل المحادثة، والمستندات تُنزَّل. */
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const VIDEO_TYPES = new Set(["video/mp4", "video/webm", "video/quicktime"]);
const AUDIO_TYPES = new Set(["audio/webm", "audio/mp4", "audio/ogg", "audio/mpeg", "audio/wav", "audio/x-m4a", "audio/aac"]);
const DOC_TYPES = new Set([
  "application/pdf", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint", "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/plain", "text/csv", "application/zip",
]);
const MEDIA_TYPES = new Set([...IMAGE_TYPES, ...VIDEO_TYPES, ...AUDIO_TYPES, ...DOC_TYPES]);
const FILE_EXT = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "video/mp4": ".mp4", "video/webm": ".webm", "video/quicktime": ".mov", "audio/webm": ".webm", "audio/mp4": ".m4a", "audio/ogg": ".ogg", "audio/mpeg": ".mp3", "audio/wav": ".wav", "audio/x-m4a": ".m4a", "audio/aac": ".aac", "application/pdf": ".pdf", "text/plain": ".txt", "text/csv": ".csv", "application/zip": ".zip" };
const MAX_ATTACHMENT = 24e6;
const EDIT_WINDOW_MS = 15 * 60_000;

const outputId = result => Number(result.insertId ?? result.lastInsertRowid);
const avatarUrl = account => account?.avatar_path ? `/api/accounts/${account.id}/avatar` : null;
const groupAvatarUrl = c => c?.avatar_path ? `/api/chat/conversations/${c.id}/avatar` : null;
const ts = v => { const t = Date.parse(String(v || "").includes("T") ? v : `${String(v || "").replace(" ", "T")}Z`); return Number.isFinite(t) ? t : 0; };
const kindOf = mime => !mime ? "text" : IMAGE_TYPES.has(mime) ? "image" : VIDEO_TYPES.has(mime) ? "video" : AUDIO_TYPES.has(mime) ? "audio" : "document";
const snippet = (m) => m.is_deleted || m.deleted_at ? "تم حذف هذه الرسالة" : m.kind === "system" ? (m.body || "") : m.body ? m.body.slice(0, 120) : ({ image: "📷 صورة", video: "🎥 فيديو", audio: "🎤 رسالة صوتية", document: `📄 ${m.attachment_name || "مستند"}` }[kindOf(m.attachment_mime)] || "");
const ONLINE_MS = 45_000;

/** فحص بسيط للبايتات الأولى حتى لا يُرفع ملف مموَّه بنوع غير حقيقي */
function sniffOk(mime, b) {
  if (mime === "image/jpeg") return b[0] === 0xff && b[1] === 0xd8;
  if (mime === "image/png") return b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e;
  if (mime === "image/webp") return b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP";
  if (mime === "application/pdf") return b.subarray(0, 5).toString("latin1") === "%PDF-";
  return true;
}

export function registerChat({ q, one, run, tx, route, putObject, getObject, hub }) {
  const inList = ids => ids.map(() => "?").join(",");
  const member = (conversationId, accountId) => one("SELECT conversation_id, last_delivered_message_id, last_read_message_id, member_role, pinned, muted, cleared_before_id FROM chat_participants WHERE conversation_id=? AND account_id=?", conversationId, accountId);
  const getConversation = async (conversationId, accountId) => {
    const conversation = await one("SELECT * FROM chat_conversations WHERE id=?", conversationId);
    const mine = conversation && await member(conversationId, accountId);
    if (!conversation || !mine) throw notFound("المحادثة غير موجودة");
    return { conversation, mine };
  };
  const isGroupAdmin = (conversation, mine, accountId) => conversation.kind === "group" && (mine.member_role === "admin" || Number(conversation.created_by) === Number(accountId));
  const participantIds = async conversationId => (await q("SELECT account_id FROM chat_participants WHERE conversation_id=?", conversationId)).map(r => Number(r.account_id));
  const notify = async (conversationId, event, { except } = {}) => {
    const ids = (await participantIds(conversationId)).filter(id => id !== Number(except));
    hub?.send(ids, { conversationId: Number(conversationId), ...event });
  };
  const presence = a => {
    const online = hub?.isOnline(a.id) || (a.last_seen_at && Date.now() - ts(a.last_seen_at) < ONLINE_MS);
    return { online: !!online, lastSeenAt: a.last_seen_at || null };
  };
  const systemMessage = async (conversationId, actorId, text) => {
    const saved = await run("INSERT INTO chat_messages (conversation_id,sender_id,body,kind) VALUES (?,?,?,'system')", conversationId, actorId, text);
    await run("UPDATE chat_conversations SET updated_at=CURRENT_TIMESTAMP WHERE id=?", conversationId);
    return outputId(saved);
  };
  const nameOf = async id => (await one("SELECT display_name FROM accounts WHERE id=?", id))?.display_name || "مستخدم";

  async function hydrate(rows, user, conversationId) {
    if (!rows.length) return [];
    const parts = await q("SELECT p.account_id, p.last_delivered_message_id d, p.last_read_message_id r FROM chat_participants p WHERE p.conversation_id=?", conversationId);
    const ids = rows.map(r => Number(r.id));
    const reactionRows = await q(`SELECT r.message_id, r.emoji, r.account_id, a.display_name FROM chat_reactions r JOIN accounts a ON a.id=r.account_id WHERE r.message_id IN (${inList(ids)}) ORDER BY r.created_at`, ...ids);
    const replyIds = [...new Set(rows.map(r => r.reply_to_id).filter(Boolean).map(Number))];
    const replies = new Map();
    if (replyIds.length) for (const r of await q(`SELECT m.id,m.sender_id,m.body,m.kind,m.attachment_mime,m.attachment_name,m.deleted_at,a.display_name sender_name FROM chat_messages m JOIN accounts a ON a.id=m.sender_id WHERE m.id IN (${inList(replyIds)})`, ...replyIds)) replies.set(Number(r.id), r);
    const reactionsOf = new Map();
    for (const r of reactionRows) {
      const list = reactionsOf.get(Number(r.message_id)) || [];
      let g = list.find(x => x.emoji === r.emoji); if (!g) { g = { emoji: r.emoji, count: 0, mine: false, names: [] }; list.push(g); }
      g.count++; g.names.push(r.display_name); if (Number(r.account_id) === Number(user.id)) g.mine = true;
      reactionsOf.set(Number(r.message_id), list);
    }
    return rows.map(m => {
      const mid = Number(m.id), own = Number(m.sender_id) === Number(user.id), deleted = !!m.deleted_at;
      const others = parts.filter(p => Number(p.account_id) !== Number(m.sender_id));
      const deliveredCount = others.filter(p => Number(p.d) >= mid).length, readCount = others.filter(p => Number(p.r) >= mid).length;
      const status = !own ? null : others.length > 0 && readCount >= others.length ? "read" : others.length > 0 && deliveredCount >= others.length ? "delivered" : "sent";
      const rp = m.reply_to_id ? replies.get(Number(m.reply_to_id)) : null;
      const mime = deleted ? null : m.attachment_mime;
      return {
        id: mid, kind: m.kind || "normal", senderId: Number(m.sender_id), senderName: m.sender_name, senderAvatarUrl: avatarUrl({ id: m.sender_id, avatar_path: m.sender_avatar }),
        body: deleted ? "" : (m.body || ""), isDeleted: deleted, edited: !!m.edited_at && !deleted, forwarded: !!Number(m.forwarded) && !deleted,
        replyTo: rp ? { id: Number(rp.id), senderId: Number(rp.sender_id), senderName: rp.sender_name, text: snippet(rp), type: rp.deleted_at ? "text" : kindOf(rp.attachment_mime), isDeleted: !!rp.deleted_at } : null,
        attachment: !deleted && m.attachment_path ? { url: `/api/chat/media/${mid}`, mime, type: kindOf(mime), name: m.attachment_name, size: m.attachment_size == null ? null : Number(m.attachment_size), durationMs: m.duration_ms == null ? null : Number(m.duration_ms) } : null,
        reactions: deleted ? [] : (reactionsOf.get(mid) || []), sentAt: m.created_at, editedAt: m.edited_at || null,
        status, deliveredCount, readCount, recipientCount: others.length,
      };
    });
  }

  /* ───────── الصور الشخصية ───────── */
  const sendImage = async (req, res, key, mime) => {
    const bytes = await getObject(key);
    if (!bytes) throw notFound("الصورة غير موجودة");
    return sendBytes(req, res, bytes, { mime, cache: "private, max-age=300" });
  };
  route("GET", "/api/accounts/:id/avatar", async ({ params, res, req }) => {
    const account = await one("SELECT avatar_path, avatar_mime FROM accounts WHERE id=? AND disabled=0", intId(params.id));
    if (!account?.avatar_path || !IMAGE_TYPES.has(account.avatar_mime)) throw notFound("لا توجد صورة لهذا الحساب");
    return sendImage(req, res, account.avatar_path, account.avatar_mime);
  });
  const readImageData = (value, label = "اختر صورة JPG أو PNG أو WebP") => {
    const match = String(value || "").match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/);
    if (!match) throw bad(label);
    const bytes = Buffer.from(match[2], "base64");
    if (bytes.length < 100 || bytes.length > 3e6) throw bad("حجم الصورة يجب ألا يتجاوز 3 ميجابايت");
    if (!sniffOk(match[1], bytes)) throw bad("الملف ليس صورة صالحة");
    return { bytes, mime: match[1] };
  };
  route("POST", "/api/me/avatar", { maxBody: 5e6 }, async ({ body, user }) => {
    const { bytes, mime } = readImageData(body.imageBase64);
    const key = `chat/avatars/${randomBytes(24).toString("hex")}`;
    await putObject(key, bytes, mime);
    await run("UPDATE accounts SET avatar_path=?, avatar_mime=? WHERE id=?", key, mime, user.id);
    return { ok: true, avatarUrl: `/api/accounts/${user.id}/avatar` };
  });

  /* ───────── جهات الاتصال والقائمة ───────── */
  route("GET", "/api/chat/contacts", async ({ user }) => {
    const rows = await q("SELECT id, display_name, role, avatar_path, last_seen_at FROM accounts WHERE disabled=0 AND id<>? ORDER BY display_name", user.id);
    return rows.map(a => ({ id: a.id, displayName: a.display_name, role: a.role, avatarUrl: avatarUrl(a), ...presence(a) }));
  });

  route("GET", "/api/chat/unread", async ({ user }) => {
    const row = await one(`SELECT COUNT(*) n FROM chat_messages m JOIN chat_participants p ON p.conversation_id=m.conversation_id AND p.account_id=?
      WHERE m.id>p.last_read_message_id AND m.id>p.cleared_before_id AND m.sender_id<>? AND m.deleted_at IS NULL AND m.kind='normal' AND p.muted=0
      AND NOT EXISTS (SELECT 1 FROM chat_message_hides h WHERE h.message_id=m.id AND h.account_id=?)`, user.id, user.id, user.id);
    return { total: Number(row.n) };
  });

  route("GET", "/api/chat/conversations", async ({ user }) => {
    // وصول القائمة إلى المستخدم المتصل يعني أن الرسائل وصلت إلى جهازه؛ القراءة لا تحدث إلا بفتح المحادثة.
    const lagging = await q(`SELECT p.conversation_id, (SELECT COALESCE(MAX(m.id),0) FROM chat_messages m WHERE m.conversation_id=p.conversation_id) latest
      FROM chat_participants p WHERE p.account_id=?`, user.id);
    const mineNow = await q("SELECT conversation_id,last_delivered_message_id FROM chat_participants WHERE account_id=?", user.id);
    const deliveredMap = new Map(mineNow.map(r => [Number(r.conversation_id), Number(r.last_delivered_message_id)]));
    for (const l of lagging) {
      if (Number(l.latest) > (deliveredMap.get(Number(l.conversation_id)) ?? 0)) {
        await run("UPDATE chat_participants SET last_delivered_message_id=? WHERE conversation_id=? AND account_id=?", l.latest, l.conversation_id, user.id);
        notify(l.conversation_id, { type: "receipt" }, { except: user.id }).catch(() => {});
      }
    }
    const rows = await q(`SELECT c.id,c.kind,c.title,c.avatar_path,c.avatar_mime,c.updated_at,c.created_by,mine.pinned,mine.muted,mine.member_role,mine.last_read_message_id,mine.cleared_before_id,
      (SELECT MAX(m.id) FROM chat_messages m WHERE m.conversation_id=c.id AND m.id>mine.cleared_before_id AND NOT EXISTS (SELECT 1 FROM chat_message_hides h WHERE h.message_id=m.id AND h.account_id=?)) last_id,
      (SELECT COUNT(*) FROM chat_messages u WHERE u.conversation_id=c.id AND u.id>mine.last_read_message_id AND u.id>mine.cleared_before_id AND u.sender_id<>? AND u.deleted_at IS NULL AND u.kind='normal'
        AND NOT EXISTS (SELECT 1 FROM chat_message_hides h WHERE h.message_id=u.id AND h.account_id=?)) unread_count
      FROM chat_conversations c JOIN chat_participants mine ON mine.conversation_id=c.id
      WHERE mine.account_id=? ORDER BY mine.pinned DESC, c.updated_at DESC, c.id DESC LIMIT 200`, user.id, user.id, user.id, user.id);
    if (!rows.length) return [];
    const convIds = rows.map(r => Number(r.id));
    const people = await q(`SELECT p.conversation_id, a.id, a.display_name, a.role, a.avatar_path, a.last_seen_at, p.member_role FROM chat_participants p JOIN accounts a ON a.id=p.account_id WHERE p.conversation_id IN (${inList(convIds)}) ORDER BY a.display_name`, ...convIds);
    const lastIds = rows.map(r => r.last_id).filter(Boolean).map(Number);
    const lastRows = new Map();
    if (lastIds.length) {
      const msgs = await q(`SELECT m.*, a.display_name sender_name FROM chat_messages m JOIN accounts a ON a.id=m.sender_id WHERE m.id IN (${inList(lastIds)})`, ...lastIds);
      for (const m of msgs) lastRows.set(Number(m.id), m);
    }
    const partState = await q(`SELECT conversation_id, account_id, last_delivered_message_id d, last_read_message_id r FROM chat_participants WHERE conversation_id IN (${inList(convIds)})`, ...convIds);
    return rows.map(c => {
      const members = people.filter(p => Number(p.conversation_id) === Number(c.id));
      const peer = members.find(a => Number(a.id) !== Number(user.id));
      const last = c.last_id ? lastRows.get(Number(c.last_id)) : null;
      let lastStatus = null;
      if (last && Number(last.sender_id) === Number(user.id) && last.kind !== "system") {
        const others = partState.filter(p => Number(p.conversation_id) === Number(c.id) && Number(p.account_id) !== Number(user.id));
        lastStatus = others.length && others.every(p => Number(p.r) >= Number(last.id)) ? "read" : others.length && others.every(p => Number(p.d) >= Number(last.id)) ? "delivered" : "sent";
      }
      return {
        id: Number(c.id), kind: c.kind, title: c.kind === "direct" ? (peer?.display_name || "محادثة") : c.title, updatedAt: c.updated_at,
        avatarUrl: c.kind === "direct" ? avatarUrl(peer) : groupAvatarUrl(c), unread: Number(c.unread_count), lastReadId: Number(c.last_read_message_id), pinned: !!Number(c.pinned), muted: !!Number(c.muted),
        peerId: c.kind === "direct" ? Number(peer?.id) : null, ...(c.kind === "direct" && peer ? presence(peer) : {}),
        memberCount: members.length, memberNames: c.kind === "group" ? members.map(a => a.display_name) : undefined,
        myRole: c.kind === "group" && (c.member_role === "admin" || Number(c.created_by) === Number(user.id)) ? "admin" : "member",
        last: last ? { id: Number(last.id), text: snippet(last), type: last.deleted_at ? "deleted" : last.kind === "system" ? "system" : kindOf(last.attachment_mime), own: Number(last.sender_id) === Number(user.id), senderName: last.sender_name, sentAt: last.created_at, status: lastStatus } : null,
      };
    });
  });

  route("GET", "/api/chat/conversations/:id", async ({ params, user }) => {
    const id = intId(params.id), { conversation: c, mine } = await getConversation(id, user.id);
    const people = await q("SELECT a.id,a.display_name,a.role,a.avatar_path,a.last_seen_at,p.member_role FROM chat_participants p JOIN accounts a ON a.id=p.account_id WHERE p.conversation_id=? ORDER BY a.display_name", id);
    const media = await q(`SELECT m.id,m.attachment_mime,m.attachment_name FROM chat_messages m WHERE m.conversation_id=? AND m.deleted_at IS NULL AND m.attachment_path IS NOT NULL AND m.id>? ORDER BY m.id DESC LIMIT 60`, id, mine.cleared_before_id);
    return {
      id, kind: c.kind, title: c.title, description: c.description || "", createdAt: c.created_at, avatarUrl: groupAvatarUrl(c), pinned: !!Number(mine.pinned), muted: !!Number(mine.muted),
      myRole: isGroupAdmin(c, mine, user.id) ? "admin" : "member",
      members: people.map(a => ({ id: Number(a.id), displayName: a.display_name, role: a.role, avatarUrl: avatarUrl(a), isAdmin: c.kind === "group" && (a.member_role === "admin" || Number(c.created_by) === Number(a.id)), ...presence(a) })),
      media: media.map(m => ({ id: Number(m.id), url: `/api/chat/media/${m.id}`, type: kindOf(m.attachment_mime), name: m.attachment_name })),
    };
  });

  route("POST", "/api/chat/direct", async ({ body, user }) => {
    const otherId = intId(body.accountId);
    if (otherId === Number(user.id)) throw bad("اختر زميلًا آخر لبدء المحادثة");
    const other = await one("SELECT id FROM accounts WHERE id=? AND disabled=0", otherId);
    if (!other) throw notFound("الحساب غير موجود أو معطّل");
    const existing = await one(`SELECT c.id FROM chat_conversations c
      WHERE c.kind='direct'
      AND EXISTS (SELECT 1 FROM chat_participants p WHERE p.conversation_id=c.id AND p.account_id=?)
      AND EXISTS (SELECT 1 FROM chat_participants p WHERE p.conversation_id=c.id AND p.account_id=?)
      AND (SELECT COUNT(*) FROM chat_participants p WHERE p.conversation_id=c.id)=2
      ORDER BY c.id LIMIT 1`, user.id, otherId);
    if (existing) return { id: Number(existing.id) };
    return tx(async () => {
      const created = await run("INSERT INTO chat_conversations (kind,created_by) VALUES ('direct',?)", user.id), id = outputId(created);
      await run("INSERT INTO chat_participants (conversation_id,account_id) VALUES (?,?),(?,?)", id, user.id, id, otherId);
      return { id };
    });
  });

  const memberIdList = (raw, exclude) => {
    try { return [...new Set((Array.isArray(raw) ? raw : []).map(intId))].filter(id => id !== Number(exclude)); }
    catch { throw bad("قائمة الأعضاء غير صالحة"); }
  };
  const assertActive = async ids => {
    if (!ids.length) return;
    const active = await q(`SELECT id FROM accounts WHERE disabled=0 AND id IN (${inList(ids)})`, ...ids);
    if (active.length !== ids.length) throw bad("بعض الأعضاء غير موجودين أو حساباتهم معطّلة");
  };

  route("POST", "/api/chat/groups", { maxBody: 1e6 }, async ({ body, user }) => {
    const title = need(body.title, "اسم المجموعة", 100), description = str(body.description, 300);
    const ids = memberIdList(body.memberIds, user.id);
    if (ids.length < 1 || ids.length > 49) throw bad("اختر عضوًا واحدًا على الأقل وحتى 49 عضوًا بالإضافة إليك");
    await assertActive(ids);
    const id = await tx(async () => {
      const created = await run("INSERT INTO chat_conversations (kind,title,description,created_by) VALUES ('group',?,?,?)", title, description, user.id), cid = outputId(created);
      await run("INSERT INTO chat_participants (conversation_id,account_id,member_role) VALUES (?,?,'admin')", cid, user.id);
      for (const accountId of ids) await run("INSERT INTO chat_participants (conversation_id,account_id) VALUES (?,?)", cid, accountId);
      await systemMessage(cid, user.id, `${await nameOf(user.id)} أنشأ المجموعة «${title}»`);
      return cid;
    });
    hub?.send(ids, { type: "conversation", conversationId: id });
    return { id };
  });

  route("PATCH", "/api/chat/conversations/:id", { maxBody: 1e5 }, async ({ params, body, user }) => {
    const id = intId(params.id), { conversation: c, mine } = await getConversation(id, user.id);
    if (c.kind !== "group") throw bad("التعديل متاح للمجموعات فقط");
    if (!isGroupAdmin(c, mine, user.id)) throw forbidden("تعديل المجموعة لمشرفيها فقط");
    const title = body.title != null ? need(body.title, "اسم المجموعة", 100) : c.title;
    const description = body.description !== undefined ? str(body.description, 300) : c.description;
    await run("UPDATE chat_conversations SET title=?, description=? WHERE id=?", title, description, id);
    if (title !== c.title) await systemMessage(id, user.id, `${await nameOf(user.id)} غيّر اسم المجموعة إلى «${title}»`);
    await notify(id, { type: "conversation" });
    return { ok: true };
  });

  route("POST", "/api/chat/conversations/:id/avatar", { maxBody: 5e6 }, async ({ params, body, user }) => {
    const id = intId(params.id), { conversation: c, mine } = await getConversation(id, user.id);
    if (c.kind !== "group" || !isGroupAdmin(c, mine, user.id)) throw forbidden("تغيير صورة المجموعة لمشرفيها فقط");
    const { bytes, mime } = readImageData(body.imageBase64);
    const key = `chat/groups/${randomBytes(24).toString("hex")}`;
    await putObject(key, bytes, mime);
    await run("UPDATE chat_conversations SET avatar_path=?, avatar_mime=? WHERE id=?", key, mime, id);
    await notify(id, { type: "conversation" });
    return { ok: true, avatarUrl: `/api/chat/conversations/${id}/avatar?v=${Date.now()}` };
  });
  route("GET", "/api/chat/conversations/:id/avatar", async ({ params, user, res, req }) => {
    const { conversation: c } = await getConversation(intId(params.id), user.id);
    if (!c.avatar_path || !IMAGE_TYPES.has(c.avatar_mime)) throw notFound("لا توجد صورة");
    return sendImage(req, res, c.avatar_path, c.avatar_mime);
  });

  route("POST", "/api/chat/conversations/:id/members", { maxBody: 1e5 }, async ({ params, body, user }) => {
    const id = intId(params.id), { conversation: c, mine } = await getConversation(id, user.id);
    if (c.kind !== "group") throw bad("الإضافة متاحة للمجموعات فقط");
    if (!isGroupAdmin(c, mine, user.id)) throw forbidden("إضافة الأعضاء لمشرفي المجموعة فقط");
    const existing = new Set(await participantIds(id));
    const ids = memberIdList(body.memberIds, user.id).filter(x => !existing.has(x));
    if (!ids.length) throw bad("اختر أعضاء جددًا لإضافتهم");
    if (existing.size + ids.length > 50) throw bad("الحد الأقصى 50 عضوًا في المجموعة");
    await assertActive(ids);
    await tx(async () => {
      for (const accountId of ids) {
        await run("INSERT INTO chat_participants (conversation_id,account_id) VALUES (?,?)", id, accountId);
        await systemMessage(id, user.id, `${await nameOf(user.id)} أضاف ${await nameOf(accountId)}`);
      }
    });
    await notify(id, { type: "conversation" });
    return { ok: true, added: ids.length };
  });

  route("DELETE", "/api/chat/conversations/:id/members/:accountId", async ({ params, user }) => {
    const id = intId(params.id), target = intId(params.accountId), { conversation: c, mine } = await getConversation(id, user.id);
    if (c.kind !== "group") throw bad("متاح للمجموعات فقط");
    const self = target === Number(user.id);
    if (!self && !isGroupAdmin(c, mine, user.id)) throw forbidden("إزالة الأعضاء لمشرفي المجموعة فقط");
    if (!await member(id, target)) throw notFound("العضو غير موجود في المجموعة");
    const others = (await participantIds(id)).filter(x => x !== target);
    await tx(async () => {
      const targetName = await nameOf(target);
      await systemMessage(id, user.id, self ? `${targetName} غادر المجموعة` : `${await nameOf(user.id)} أزال ${targetName}`);
      await run("DELETE FROM chat_participants WHERE conversation_id=? AND account_id=?", id, target);
      // لا تبقى مجموعة بلا مشرف: يُرقّى أقدم عضو
      const admins = await q("SELECT p.account_id FROM chat_participants p WHERE p.conversation_id=? AND p.member_role='admin'", id);
      const creatorStays = others.includes(Number(c.created_by));
      if (!admins.length && !creatorStays && others.length) await run("UPDATE chat_participants SET member_role='admin' WHERE conversation_id=? AND account_id=?", id, others[0]);
    });
    hub?.send([...others, target], { type: "conversation", conversationId: id });
    return { ok: true };
  });

  route("POST", "/api/chat/conversations/:id/members/:accountId/role", async ({ params, body, user }) => {
    const id = intId(params.id), target = intId(params.accountId), { conversation: c, mine } = await getConversation(id, user.id);
    if (c.kind !== "group" || !isGroupAdmin(c, mine, user.id)) throw forbidden("لمشرفي المجموعة فقط");
    if (!await member(id, target)) throw notFound("العضو غير موجود");
    if (Number(c.created_by) === target) throw bad("لا يمكن تغيير صلاحية منشئ المجموعة");
    await run("UPDATE chat_participants SET member_role=? WHERE conversation_id=? AND account_id=?", body.admin ? "admin" : "member", id, target);
    await notify(id, { type: "conversation" });
    return { ok: true };
  });

  route("PATCH", "/api/chat/conversations/:id/prefs", async ({ params, body, user }) => {
    const id = intId(params.id); await getConversation(id, user.id);
    if (body.pinned !== undefined) {
      if (body.pinned) { const n = await one("SELECT COUNT(*) n FROM chat_participants WHERE account_id=? AND pinned=1", user.id); if (Number(n.n) >= 3) throw bad("يمكن تثبيت 3 محادثات كحد أقصى"); }
      await run("UPDATE chat_participants SET pinned=? WHERE conversation_id=? AND account_id=?", body.pinned ? 1 : 0, id, user.id);
    }
    if (body.muted !== undefined) await run("UPDATE chat_participants SET muted=? WHERE conversation_id=? AND account_id=?", body.muted ? 1 : 0, id, user.id);
    return { ok: true };
  });

  route("POST", "/api/chat/conversations/:id/clear", async ({ params, user }) => {
    const id = intId(params.id); await getConversation(id, user.id);
    const latest = Number((await one("SELECT COALESCE(MAX(id),0) n FROM chat_messages WHERE conversation_id=?", id)).n);
    await run("UPDATE chat_participants SET cleared_before_id=?, last_read_message_id=CASE WHEN last_read_message_id<? THEN ? ELSE last_read_message_id END, last_delivered_message_id=CASE WHEN last_delivered_message_id<? THEN ? ELSE last_delivered_message_id END WHERE conversation_id=? AND account_id=?", latest, latest, latest, latest, latest, id, user.id);
    return { ok: true };
  });

  route("POST", "/api/chat/conversations/:id/typing", async ({ params, user }) => {
    const id = intId(params.id); await getConversation(id, user.id);
    hub?.setTyping(id, user.id, true);
    await notify(id, { type: "typing", accountId: Number(user.id), name: user.displayName }, { except: user.id });
    return { ok: true };
  });

  /* ───────── الرسائل ───────── */
  route("GET", "/api/chat/conversations/:id/messages", async ({ params, query, user }) => {
    const id = intId(params.id), { mine } = await getConversation(id, user.id);
    const after = Math.max(0, Math.trunc(Number(query.after) || 0)), before = Math.max(0, Math.trunc(Number(query.before) || 0)), around = Math.max(0, Math.trunc(Number(query.around) || 0));
    const limit = Math.min(100, Math.max(1, Math.trunc(Number(query.limit) || 60)));
    const base = `SELECT m.*, a.display_name sender_name, a.avatar_path sender_avatar FROM chat_messages m JOIN accounts a ON a.id=m.sender_id
      WHERE m.conversation_id=? AND m.id>? AND NOT EXISTS (SELECT 1 FROM chat_message_hides h WHERE h.message_id=m.id AND h.account_id=?)`;
    const floor = Number(mine.cleared_before_id);
    let rows;
    if (after) rows = await q(`${base} AND m.id>? ORDER BY m.id ASC LIMIT ${limit}`, id, floor, user.id, after);
    else if (around) rows = await q(`${base} AND m.id>=? ORDER BY m.id ASC LIMIT ${limit + 20}`, id, floor, user.id, Math.max(floor + 1, around - 25));
    else if (before) rows = (await q(`${base} AND m.id<? ORDER BY m.id DESC LIMIT ${limit}`, id, floor, user.id, before)).reverse();
    else rows = (await q(`${base} ORDER BY m.id DESC LIMIT ${limit}`, id, floor, user.id)).reverse();
    return hydrate(rows, user, id);
  });

  route("POST", "/api/chat/conversations/:id/seen", async ({ params, user }) => {
    const id = intId(params.id); await getConversation(id, user.id);
    const latest = Number((await one("SELECT COALESCE(MAX(id),0) n FROM chat_messages WHERE conversation_id=?", id)).n);
    const result = await run(`UPDATE chat_participants SET
      last_delivered_message_id=CASE WHEN last_delivered_message_id<? THEN ? ELSE last_delivered_message_id END,
      last_read_message_id=CASE WHEN last_read_message_id<? THEN ? ELSE last_read_message_id END
      WHERE conversation_id=? AND account_id=? AND (last_read_message_id<? OR last_delivered_message_id<?)`, latest, latest, latest, latest, id, user.id, latest, latest);
    if (result.changes) await notify(id, { type: "receipt" }, { except: user.id });
    return { ok: true, through: latest };
  });

  const parseAttachment = body => {
    if (body.attachmentData == null) return null;
    const match = String(body.attachmentData).match(/^data:([^;,]*)(?:;[^;,]*)*;base64,([A-Za-z0-9+/]+={0,2})$/);
    const mime = (match?.[1] || "").toLowerCase();
    if (!match || !MEDIA_TYPES.has(mime)) throw bad("نوع الملف غير مدعوم؛ أرسل صورة أو فيديو أو صوتًا أو مستند (PDF/Word/Excel/PowerPoint/نص)");
    const bytes = Buffer.from(match[2], "base64");
    if (bytes.length < 20 || bytes.length > MAX_ATTACHMENT) throw bad("حجم المرفق يجب ألا يتجاوز 24 ميجابايت");
    if (!sniffOk(mime, bytes)) throw bad("محتوى الملف لا يطابق نوعه");
    const name = String(body.attachmentName || `مرفق${FILE_EXT[mime] || ""}`).replace(/[\\/\r\n\u0000]/g, "_").slice(0, 160);
    const duration = AUDIO_TYPES.has(mime) && Number.isFinite(Number(body.durationMs)) ? Math.min(3_600_000, Math.max(0, Math.trunc(Number(body.durationMs)))) : null;
    return { bytes, mime, name, duration };
  };

  async function insertMessage({ conversationId, user, text, attachment, replyToId, forwarded, stored }) {
    let path = stored?.path ?? null;
    if (attachment) { path = `chat/media/${randomBytes(24).toString("hex")}`; await putObject(path, attachment.bytes, attachment.mime); }
    const a = attachment || stored || {};
    const messageId = await tx(async () => {
      const saved = await run("INSERT INTO chat_messages (conversation_id,sender_id,body,attachment_path,attachment_name,attachment_mime,attachment_size,duration_ms,reply_to_id,forwarded) VALUES (?,?,?,?,?,?,?,?,?,?)",
        conversationId, user.id, text || null, path, path ? (a.name ?? null) : null, path ? (a.mime ?? null) : null, path ? (a.bytes ? a.bytes.length : (a.size ?? null)) : null, path ? (a.duration ?? a.durationMs ?? null) : null, replyToId || null, forwarded ? 1 : 0);
      const id = outputId(saved);
      await run("UPDATE chat_conversations SET updated_at=CURRENT_TIMESTAMP WHERE id=?", conversationId);
      await run("UPDATE chat_participants SET last_delivered_message_id=CASE WHEN last_delivered_message_id<? THEN ? ELSE last_delivered_message_id END, last_read_message_id=CASE WHEN last_read_message_id<? THEN ? ELSE last_read_message_id END WHERE conversation_id=? AND account_id=?", id, id, id, id, conversationId, user.id);
      return id;
    });
    hub?.setTyping(conversationId, user.id, false);
    await notify(conversationId, { type: "message", messageId, senderId: Number(user.id), senderName: user.displayName, preview: snippet({ body: text, attachment_mime: path ? a.mime : null, attachment_name: a.name }) }, {});
    return messageId;
  }

  route("POST", "/api/chat/conversations/:id/messages", { maxBody: 34e6 }, async ({ params, body, user }) => {
    const id = intId(params.id); await getConversation(id, user.id);
    const text = str(body.text, 4000) || "";
    const attachment = parseAttachment(body);
    if (!text && !attachment) throw bad("اكتب رسالة أو أرفق ملفًا");
    let replyToId = null;
    if (body.replyToId != null) {
      replyToId = intId(body.replyToId);
      const target = await one("SELECT id FROM chat_messages WHERE id=? AND conversation_id=?", replyToId, id);
      if (!target) throw bad("الرسالة التي ترد عليها غير موجودة");
    }
    const messageId = await insertMessage({ conversationId: id, user, text, attachment, replyToId });
    return { id: messageId, ok: true };
  });

  route("POST", "/api/chat/messages/:id/edit", { maxBody: 1e5 }, async ({ params, body, user }) => {
    const id = intId(params.id), m = await one("SELECT * FROM chat_messages WHERE id=?", id);
    if (!m || !await member(m.conversation_id, user.id)) throw notFound("الرسالة غير موجودة");
    if (Number(m.sender_id) !== Number(user.id) || m.deleted_at || m.kind !== "normal") throw forbidden("يمكنك تعديل رسائلك النصية فقط");
    if (Date.now() - ts(m.created_at) > EDIT_WINDOW_MS) throw bad("انتهت مهلة تعديل الرسالة (15 دقيقة)");
    const text = str(body.text, 4000);
    if (!text && !m.attachment_path) throw bad("لا يمكن ترك الرسالة فارغة");
    await run("UPDATE chat_messages SET body=?, edited_at=CURRENT_TIMESTAMP WHERE id=?", text, id);
    await notify(m.conversation_id, { type: "update", messageId: id });
    return { ok: true };
  });

  route("POST", "/api/chat/messages/delete", { maxBody: 1e6 }, async ({ body, user }) => {
    let ids;
    try { ids = [...new Set((Array.isArray(body.messageIds) ? body.messageIds : []).map(intId))]; }
    catch { throw bad("قائمة الرسائل غير صالحة"); }
    if (!ids.length || ids.length > 100) throw bad("اختر من رسالة واحدة إلى 100 رسالة");
    const scope = body.scope === "me" ? "me" : "all";
    const touched = new Set();
    await tx(async () => {
      const messages = [];
      for (const id of ids) {
        const message = await one("SELECT id,conversation_id,sender_id,deleted_at,kind FROM chat_messages WHERE id=?", id);
        if (!message || !await member(message.conversation_id, user.id)) throw notFound("بعض الرسائل غير موجودة");
        if (scope === "all" && Number(message.sender_id) !== Number(user.id)) throw new HttpError(403, "يمكن حذف رسائلك أنت فقط لدى الجميع");
        messages.push(message);
      }
      for (const message of messages) {
        touched.add(Number(message.conversation_id));
        if (scope === "me") {
          if (!await one("SELECT 1 x FROM chat_message_hides WHERE message_id=? AND account_id=?", message.id, user.id)) await run("INSERT INTO chat_message_hides (message_id,account_id) VALUES (?,?)", message.id, user.id);
        } else if (!message.deleted_at) {
          await run("UPDATE chat_messages SET body=NULL,attachment_path=NULL,attachment_name=NULL,attachment_mime=NULL,attachment_size=NULL,duration_ms=NULL,deleted_at=CURRENT_TIMESTAMP WHERE id=?", message.id);
          await run("DELETE FROM chat_reactions WHERE message_id=?", message.id);
        }
      }
    });
    if (scope === "all") for (const cid of touched) await notify(cid, { type: "update" });
    return { ok: true, deleted: ids.length, scope };
  });

  route("POST", "/api/chat/messages/:id/react", async ({ params, body, user }) => {
    const id = intId(params.id), m = await one("SELECT id,conversation_id,deleted_at,kind FROM chat_messages WHERE id=?", id);
    if (!m || !await member(m.conversation_id, user.id) || m.deleted_at || m.kind !== "normal") throw notFound("الرسالة غير موجودة");
    const emoji = String(body.emoji || "").trim();
    if (emoji && (emoji.length > 16 || !/\p{Extended_Pictographic}/u.test(emoji))) throw bad("تفاعل غير صالح");
    await tx(async () => {
      const current = await one("SELECT emoji FROM chat_reactions WHERE message_id=? AND account_id=?", id, user.id);
      await run("DELETE FROM chat_reactions WHERE message_id=? AND account_id=?", id, user.id);
      if (emoji && current?.emoji !== emoji) await run("INSERT INTO chat_reactions (message_id,account_id,emoji) VALUES (?,?,?)", id, user.id, emoji);
    });
    await notify(m.conversation_id, { type: "update", messageId: id });
    return { ok: true };
  });

  route("GET", "/api/chat/messages/:id/info", async ({ params, user }) => {
    const id = intId(params.id), m = await one("SELECT id,conversation_id,sender_id,created_at FROM chat_messages WHERE id=?", id);
    if (!m || !await member(m.conversation_id, user.id)) throw notFound("الرسالة غير موجودة");
    if (Number(m.sender_id) !== Number(user.id)) throw forbidden("تفاصيل الاستلام لصاحب الرسالة فقط");
    const rows = await q("SELECT a.id,a.display_name,a.avatar_path,p.last_delivered_message_id d,p.last_read_message_id r FROM chat_participants p JOIN accounts a ON a.id=p.account_id WHERE p.conversation_id=? AND p.account_id<>? ORDER BY a.display_name", m.conversation_id, user.id);
    const out = rows.map(a => ({ id: Number(a.id), displayName: a.display_name, avatarUrl: avatarUrl(a), delivered: Number(a.d) >= Number(id), read: Number(a.r) >= Number(id) }));
    return { sentAt: m.created_at, read: out.filter(x => x.read), delivered: out.filter(x => x.delivered && !x.read), pending: out.filter(x => !x.delivered) };
  });

  route("POST", "/api/chat/forward", { maxBody: 1e6 }, async ({ body, user }) => {
    let messageIds, conversationIds;
    try {
      messageIds = [...new Set((Array.isArray(body.messageIds) ? body.messageIds : []).map(intId))];
      conversationIds = [...new Set((Array.isArray(body.conversationIds) ? body.conversationIds : []).map(intId))];
    } catch { throw bad("بيانات التوجيه غير صالحة"); }
    if (!messageIds.length || messageIds.length > 20 || !conversationIds.length || conversationIds.length > 10) throw bad("اختر حتى 20 رسالة وحتى 10 محادثات");
    for (const cid of conversationIds) await getConversation(cid, user.id);
    const messages = [];
    for (const mid of messageIds.sort((a, b) => a - b)) {
      const m = await one("SELECT * FROM chat_messages WHERE id=?", mid);
      if (!m || !await member(m.conversation_id, user.id)) throw notFound("بعض الرسائل غير موجودة");
      if (m.deleted_at || m.kind !== "normal") throw bad("لا يمكن توجيه رسالة محذوفة أو رسالة نظام");
      messages.push(m);
    }
    for (const cid of conversationIds) for (const m of messages) {
      await insertMessage({ conversationId: cid, user, text: m.body, forwarded: true, stored: m.attachment_path ? { path: m.attachment_path, name: m.attachment_name, mime: m.attachment_mime, size: m.attachment_size, durationMs: m.duration_ms } : null });
    }
    return { ok: true, sent: messages.length * conversationIds.length };
  });

  route("GET", "/api/chat/search", async ({ query, user }) => {
    const text = String(query.q || "").trim().slice(0, 80);
    if (text.length < 2) return [];
    const like = `%${text.replace(/[!%_]/g, "!$&")}%`;
    const params = [user.id, user.id, like], where = ["m.deleted_at IS NULL", "m.kind='normal'", "m.id>p.cleared_before_id", "m.body LIKE ? ESCAPE '!'"];
    let cond = "";
    if (query.conversationId) { cond = " AND m.conversation_id=?"; params.push(intId(query.conversationId)); }
    const rows = await q(`SELECT m.id,m.conversation_id,m.body,m.created_at,a.display_name sender_name,c.kind,c.title,
      (SELECT x.display_name FROM chat_participants cp JOIN accounts x ON x.id=cp.account_id WHERE cp.conversation_id=c.id AND cp.account_id<>? LIMIT 1) peer_name
      FROM chat_messages m JOIN chat_participants p ON p.conversation_id=m.conversation_id AND p.account_id=? JOIN chat_conversations c ON c.id=m.conversation_id JOIN accounts a ON a.id=m.sender_id
      WHERE ${where.join(" AND ")}${cond} AND NOT EXISTS (SELECT 1 FROM chat_message_hides h WHERE h.message_id=m.id AND h.account_id=p.account_id)
      ORDER BY m.id DESC LIMIT 40`, ...[user.id, user.id, like, ...(query.conversationId ? [intId(query.conversationId)] : [])]);
    return rows.map(r => ({ messageId: Number(r.id), conversationId: Number(r.conversation_id), title: r.kind === "direct" ? r.peer_name : r.title, senderName: r.sender_name, text: String(r.body).slice(0, 160), sentAt: r.created_at }));
  });

  route("GET", "/api/chat/media/:id", async ({ params, query, user, res, req }) => {
    const m = await one(`SELECT m.attachment_path,m.attachment_mime,m.attachment_name,m.deleted_at FROM chat_messages m
      JOIN chat_participants p ON p.conversation_id=m.conversation_id AND p.account_id=? WHERE m.id=?`, user.id, intId(params.id));
    if (!m?.attachment_path || m.deleted_at || !MEDIA_TYPES.has(m.attachment_mime)) throw notFound("المرفق غير موجود");
    const bytes = await getObject(m.attachment_path);
    if (!bytes) throw notFound("المرفق غير موجود");
    const inline = !DOC_TYPES.has(m.attachment_mime) && query.download !== "1";
    return sendBytes(req, res, bytes, { mime: m.attachment_mime, disposition: inline ? "inline" : "attachment", name: inline ? null : m.attachment_name, cache: "private, max-age=3600" });
  });

  /* ───────── بث لحظي (SSE) ───────── */
  route("GET", "/api/chat/stream", async ({ res, user }) => {
    res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    res.write("retry: 3000\n\n");
    const announce = online => { hub.broadcast({ type: "presence", accountId: Number(user.id), online, lastSeenAt: new Date().toISOString().slice(0, 19).replace("T", " ") }, Number(user.id)); };
    hub.add(user.id, res, () => { if (!hub.isOnline(user.id)) announce(false); });
    res.write(`data: ${JSON.stringify({ type: "ready" })}\n\n`);
    announce(true);
    return res;
  });
}
