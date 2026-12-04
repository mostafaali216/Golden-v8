/** مركز أحداث لحظي (SSE) داخل العملية: يدفع إشعارات المحادثة للمتصلين، مع حضور (online) وحالة «يكتب…». */
export function createHub() {
  const clients = new Map();           // accountId -> Set<res>
  const typing = new Map();            // `${conv}:${account}` -> timeout
  const presence = new Map();          // accountId -> last ping (ms)
  const write = (res, event) => { try { res.write(`data: ${JSON.stringify(event)}\n\n`); } catch {} };
  return {
    add(accountId, res, onClose) {
      const id = Number(accountId);
      if (!clients.has(id)) clients.set(id, new Set());
      clients.get(id).add(res); presence.set(id, Date.now());
      const beat = setInterval(() => { try { res.write(": ping\n\n"); presence.set(id, Date.now()); } catch {} }, 20_000);
      res.on("close", () => { clearInterval(beat); clients.get(id)?.delete(res); if (!clients.get(id)?.size) clients.delete(id); presence.set(id, Date.now()); onClose?.(); });
    },
    broadcast(event, exceptId) { for (const [id, set] of clients) if (id !== Number(exceptId)) for (const res of set) write(res, event); },
    send(accountIds, event) { for (const id of new Set(accountIds.map(Number))) for (const res of clients.get(id) || []) write(res, event); },
    isOnline: id => clients.has(Number(id)),
    lastPing: id => presence.get(Number(id)) || 0,
    setTyping(conversationId, accountId, until) {
      const key = `${conversationId}:${accountId}`; clearTimeout(typing.get(key));
      if (until) typing.set(key, setTimeout(() => typing.delete(key), 6000).unref?.() ?? 0); else typing.delete(key);
    },
    typingIn: (conversationId, accountIds) => accountIds.filter(id => typing.has(`${conversationId}:${id}`)),
  };
}
