import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

/** تخزين محلي على القرص عند غياب بيانات Manus (للتشغيل على خادمك الخاص). المسار: DATA_DIR/objects */
const localRoot = () => resolve(process.env.DATA_DIR || "data", "objects");
const useLocal = () => !String(process.env.MANUS_API_URL || "").trim() || !process.env.MANUS_API_KEY;
const localPath = key => join(localRoot(), validateKey(key));

const baseUrl = () => String(process.env.MANUS_API_URL || "").replace(/\/+$/, "");

function credentials() {
  const apiUrl = baseUrl();
  const apiKey = process.env.MANUS_API_KEY;
  if (!apiUrl || !apiKey) throw new Error("Manus Storage is unavailable: runtime API credentials are missing");
  return { apiUrl, apiKey };
}

function validateKey(key) {
  const value = String(key || "");
  if (!/^[A-Za-z0-9/_-]{1,180}$/.test(value) || value.startsWith("/") || value.includes("..")) {
    throw new TypeError("Invalid storage object key");
  }
  return value;
}

async function presignedUrl(operation, key) {
  const { apiUrl, apiKey } = credentials();
  const endpoint = `${apiUrl}/v1/storage/presign/${operation}?path=${encodeURIComponent(validateKey(key))}`;
  const response = await fetch(endpoint, {
    method: "GET",
    headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || typeof payload.url !== "string") {
    throw new Error(`Manus Storage presign failed (${response.status})`);
  }
  const signed = new URL(payload.url);
  if (signed.protocol !== "https:") throw new Error("Storage returned a non-HTTPS transfer URL");
  return signed;
}

export async function putObject(key, bytes, mime) {
  const data = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  if (!data.length) throw new TypeError("Cannot store an empty object");
  if (useLocal()) { const file = localPath(key); await mkdir(dirname(file), { recursive: true }); await writeFile(file, data); return; }
  const url = await presignedUrl("put", key);
  const response = await fetch(url, {
    method: "PUT",
    headers: { "Content-Type": String(mime || "application/octet-stream") },
    body: data,
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(`Manus Storage upload failed (${response.status})`);
}

export async function getObject(key) {
  if (useLocal()) { try { const bytes = await readFile(localPath(key)); return bytes.length ? bytes : null; } catch (e) { if (e.code === "ENOENT") return null; throw e; } }
  const url = await presignedUrl("get", key);
  const response = await fetch(url, {
    method: "GET",
    signal: AbortSignal.timeout(60_000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Manus Storage download failed (${response.status})`);
  const bytes = Buffer.from(await response.arrayBuffer());
  return bytes.length ? bytes : null;
}

export async function deleteObject(key) {
  try {
    if (useLocal()) { const { unlink } = await import("node:fs/promises"); await unlink(localPath(key)); return true; }
    const r = await fetch(await presignedUrl("delete", key), { method: "DELETE", signal: AbortSignal.timeout(20_000) }); return r.ok;
  } catch { return false; }
}
