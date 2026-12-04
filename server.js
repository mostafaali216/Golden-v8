import { createServer } from "node:http";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { openDb } from "./lib/db.js";
import { createApp } from "./lib/app.js";
import { hashPassword, passwordProblem } from "./lib/security.js";

const here = dirname(fileURLToPath(import.meta.url));

async function main() {
  const db = await openDb();
  await db.migrate();

  const existing = await db.get("SELECT id FROM accounts LIMIT 1", []);
  if (!existing) {
    const username = (process.env.ADMIN_USERNAME || "owner").toLowerCase();
    let password = process.env.ADMIN_PASSWORD;
    const generated = !password;
    if (generated) password = `${randomBytes(18).toString("base64url")}7a`;
    const problem = passwordProblem(password);
    if (problem) throw new Error(`ADMIN_PASSWORD غير مقبولة: ${problem}`);
    await db.run(
      "INSERT INTO accounts (username,password_hash,display_name,role,must_change_password) VALUES (?,?,?,?,1)",
      [username, hashPassword(password), process.env.ADMIN_DISPLAY_NAME || "مدير النظام", "admin"],
    );
    if (generated) {
      console.info(`\n=== تم إنشاء حساب المدير الأول ===\nاسم المستخدم: ${username}\nكلمة المرور المؤقتة: ${password}\nسيُطلب تغييرها عند أول دخول.\n`);
    } else {
      console.info(`تم إنشاء حساب المدير ${username} باستخدام ADMIN_PASSWORD؛ تغييرها مطلوب عند أول دخول.`);
    }
  }

  const secureCookies = Boolean(process.env.MANUS_API_URL) || process.env.COOKIE_SECURE === "true" || process.env.NODE_ENV === "production";
  const handler = createApp(db, { publicDir: resolve(here, "public"), secureCookies });
  const port = Number(process.env.PORT || 3000);
  const server = createServer(handler);
  server.listen(port, "0.0.0.0", () => console.info(`Golden يعمل على المنفذ ${port}`));
  handler.startJobs?.();

  const shutdown = async () => {
    server.close(async () => {
      try { await db.close(); } finally { process.exit(0); }
    });
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}

main().catch(error => {
  console.error("تعذر تشغيل Golden:", error?.stack || error);
  process.exit(1);
});
