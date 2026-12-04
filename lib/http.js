/** إرسال بايتات مع دعم Range (مطلوب لتشغيل الفيديو والصوت على iOS/Safari) */
export function sendBytes(req, res, bytes, { mime, disposition = "inline", name, cache = "private, max-age=3600" }) {
  const total = bytes.length;
  const headers = { "Content-Type": mime, "Accept-Ranges": "bytes", "Cache-Control": cache, "X-Content-Type-Options": "nosniff" };
  if (disposition !== "inline" || name) {
    const safe = String(name || "file").replace(/[\r\n"\\]/g, "_");
    headers["Content-Disposition"] = `${disposition}; filename*=UTF-8''${encodeURIComponent(safe)}`;
  } else headers["Content-Disposition"] = "inline";
  const range = String(req.headers.range || "").match(/^bytes=(\d*)-(\d*)$/);
  if (range && (range[1] || range[2])) {
    let start = range[1] === "" ? Math.max(0, total - Number(range[2])) : Number(range[1]);
    let end = range[1] === "" || range[2] === "" ? total - 1 : Math.min(Number(range[2]), total - 1);
    if (start >= total || start > end) { res.writeHead(416, { "Content-Range": `bytes */${total}` }); res.end(); return res; }
    res.writeHead(206, { ...headers, "Content-Range": `bytes ${start}-${end}/${total}`, "Content-Length": end - start + 1 });
    res.end(bytes.subarray(start, end + 1)); return res;
  }
  res.writeHead(200, { ...headers, "Content-Length": total });
  res.end(bytes); return res;
}
