#!/usr/bin/env node
// حارس إعدادات البناء: يفشل مبكرًا لو رجعت أخطاء Jobs أو اسم الـ EXE. شغّله بـ: node scripts/check-ci.mjs
import { readFileSync, readdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const errors = [];
const wfDir = resolve(root, ".github/workflows");
for (const f of readdirSync(wfDir).filter(x => /\.ya?ml$/.test(x))) {
  const t = readFileSync(resolve(wfDir, f), "utf8");
  if (/\t/.test(t)) errors.push(`${f}: يحتوي على Tab (YAML يمنعها)`);
  if (!/^on:\s*$/m.test(t)) errors.push(`${f}: لا يوجد on:`);
  if (!/^\s{2}push:\s*$/m.test(t) || !/^\s{4}branches:\s*\[[^\]]*\bmain\b/m.test(t)) errors.push(`${f}: لازم push على branches: [main]`);
  if (!/^\s{2}workflow_dispatch:/m.test(t)) errors.push(`${f}: لازم workflow_dispatch`);
  t.split("\n").forEach((l, i) => { if (/^\s*(-\s*)?if:/.test(l) && /\bsecrets\./.test(l)) errors.push(`${f}:${i + 1}: secrets غير مسموح داخل if: (يمنع ظهور الـ Jobs) — حوّلها إلى env على مستوى الـ job`); });
  if (!/^jobs:\s*$/m.test(t)) errors.push(`${f}: لا يوجد jobs:`);
}
const pkg = JSON.parse(readFileSync(resolve(root, "apps/desktop/package.json"), "utf8"));
const OK = new Set(["version", "arch", "ext", "name", "productName", "os", "channel"]);
const names = [pkg.build?.artifactName, pkg.build?.nsis?.artifactName, pkg.build?.portable?.artifactName, pkg.build?.win?.artifactName].filter(Boolean);
if (!names.length) errors.push("apps/desktop: لا يوجد artifactName");
for (const n of names) for (const m of n.matchAll(/\$\{([^}]+)\}/g)) { const k = m[1]; if (!OK.has(k) && !k.startsWith("env.")) errors.push(`artifactName "${n}": الماكرو \${${k}} غير مدعوم (استخدم ${[...OK].join(", ")})`); }
if (pkg.build?.nsis?.artifactName === pkg.build?.portable?.artifactName) errors.push("اسم nsis و portable متطابقان");
if (!/--publish never/.test(pkg.scripts?.["build:exe"] || "")) errors.push("build:exe لازم يحتوي --publish never");
if (errors.length) { console.error("✖ مشاكل في إعدادات البناء:\n- " + errors.join("\n- ")); process.exit(1); }
console.log("✔ إعدادات GitHub Actions و electron-builder سليمة");
