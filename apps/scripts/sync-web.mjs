// ينسخ واجهة الموقع (public) إلى www داخل مشروع التطبيق ويكتب عنوان الخادم الافتراضي.
// الاستعمال: node apps/scripts/sync-web.mjs <android|desktop> [SERVER_URL]
import { cpSync, rmSync, mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const target = process.argv[2], server = (process.argv[3] || process.env.GOLDEN_SERVER || "").replace(/\/+$/, "");
if (!["android", "desktop"].includes(target)) { console.error("usage: sync-web.mjs <android|desktop> [SERVER_URL]"); process.exit(1); }
const www = resolve(root, "apps", target, "www");
rmSync(www, { recursive: true, force: true }); mkdirSync(www, { recursive: true });
cpSync(resolve(root, "public"), www, { recursive: true });
// طبقة خاصة بكل تطبيق: apps/<target>/src تُنسخ فوق الموقع (index.html وcss وjs خاصة بهوية التطبيق)
const overlay = resolve(root, "apps", target, "src");
if (existsSync(overlay)) cpSync(overlay, www, { recursive: true });
rmSync(resolve(www, "sw.js"), { force: true }); // لا حاجة لـ service worker داخل التطبيق
const appVersion = JSON.parse(readFileSync(resolve(root, "apps", target, "package.json"), "utf8")).version;
writeFileSync(resolve(www, "app-config.js"), `window.GOLDEN_DEFAULT_SERVER = ${JSON.stringify(server)};\nwindow.GOLDEN_APP = ${JSON.stringify({ target, version: appVersion })};\n`);
console.log(`www ready for ${target}; server = ${server || "(يُدخل عند أول تشغيل)"}`);
