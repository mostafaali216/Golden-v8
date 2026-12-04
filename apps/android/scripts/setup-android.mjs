// يجهّز مشروع أندرويد: يضيف المنصة، الصلاحيات، وأيقونة Golden. يُشغَّل بعد sync-web.
import { execSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync, renameSync, copyFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const here = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const run = c => execSync(c, { cwd: here, stdio: "inherit" });
const capacitorRuntime = resolve(here, "node_modules/@capacitor/core/dist/capacitor.js");
const webRuntime = resolve(here, "www/capacitor.js");

if (!existsSync(capacitorRuntime)) {
  throw new Error("Capacitor runtime not found: " + capacitorRuntime);
}

copyFileSync(capacitorRuntime, webRuntime);
console.log("✔ Capacitor runtime copied to www");

if (!existsSync(resolve(here, "android"))) run("npx cap add android");
run("npx cap sync android");
// الصلاحيات
const mf = resolve(here, "android/app/src/main/AndroidManifest.xml");
let x = readFileSync(mf, "utf8");
for (const p of ["INTERNET", "RECORD_AUDIO", "CAMERA", "MODIFY_AUDIO_SETTINGS", "POST_NOTIFICATIONS", "VIBRATE", "USE_BIOMETRIC", "USE_FINGERPRINT", "READ_MEDIA_IMAGES", "READ_MEDIA_VIDEO", "ACCESS_FINE_LOCATION", "ACCESS_COARSE_LOCATION"]) {
  const line = `<uses-permission android:name="android.permission.${p}" />`;
  if (!x.includes(line)) x = x.replace("</manifest>", `    ${line}\n</manifest>`);
}
// أندرويد 12 وأقل: قراءة التخزين للمعرض (لا تُطلب على 13+ حيث تحل محلها READ_MEDIA_*)
if (!x.includes("READ_EXTERNAL_STORAGE")) x = x.replace("</manifest>", `    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />\n</manifest>`);
// أندرويد 9 وأقل: الكتابة في مجلد المستندات (الحفظ المباشر للملفات)
if (!x.includes("WRITE_EXTERNAL_STORAGE")) x = x.replace("</manifest>", `    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="28" />\n</manifest>`);
if (!x.includes("requestLegacyExternalStorage")) x = x.replace("<application", '<application android:requestLegacyExternalStorage="true"');
// الكاميرا والميكروفون اختياريان حتى لا يستبعد المتجر الأجهزة التي تفتقدهما
for (const f of ["camera", "microphone"]) if (!x.includes(`android.hardware.${f}"`)) x = x.replace("</manifest>", `    <uses-feature android:name="android.hardware.${f}" android:required="false" />\n</manifest>`);
if (!x.includes('android:label="Golden"')) x = x.replace(/(<application[^>]*?)android:label="[^"]*"/, '$1android:label="Golden"');
writeFileSync(mf, x);
// الجسر الأصلي: حفظ التنزيلات (MediaStore)، الصلاحيات، البصمة (androidx.biometric)، والإشعارات المحلية
{
  const jdir = resolve(here, "android/app/src/main/java/com/golden/center"); mkdirSync(jdir, { recursive: true });
  for (const f of ["GoldenNativePlugin.java", "MainActivity.java"]) writeFileSync(resolve(jdir, f), readFileSync(resolve(here, "native", f), "utf8"));
  const gf = resolve(here, "android/app/build.gradle"); let g = readFileSync(gf, "utf8");
  if (!g.includes("androidx.biometric:biometric")) { g = g.replace(/dependencies\s*\{/, `dependencies {\n    implementation "androidx.biometric:biometric:1.1.0"`); writeFileSync(gf, g); }
  console.log("✔ GoldenNative plugin installed");
}
// Firebase (إشعارات والتطبيق مغلق): ضع google-services.json بجوار package.json (أو سرّ GOOGLE_SERVICES_JSON في GitHub)
const gs = resolve(here, "google-services.json");
if (existsSync(gs)) { writeFileSync(resolve(here, "android/app/google-services.json"), readFileSync(gs)); console.log("✔ تم تفعيل Firebase للإشعارات"); }
else console.log("ℹ لا يوجد google-services.json — الإشعارات تعمل أثناء فتح التطبيق فقط");
// الأيقونة والشاشة الافتتاحية: شعار Golden (دائرة شفافة) على خلفية سبج داكنة. المقدمة آمنة للـ adaptive (66% من الإطار).
const res = resolve(here, "android/app/src/main/res");
let sharp = null; try { sharp = (await import("sharp")).default; } catch {}
const logo = resolve(here, "src/img/logo-go.png");
const BG = { r: 7, g: 9, b: 15, alpha: 1 };
if (sharp) {
  const legacy = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 }, adaptive = { mdpi: 108, hdpi: 162, xhdpi: 216, xxhdpi: 324, xxxhdpi: 432 };
  const bgSvg = n => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${n}" height="${n}"><defs><radialGradient id="g" cx="50%" cy="38%" r="75%"><stop offset="0" stop-color="#1d2434"/><stop offset="1" stop-color="#07090f"/></radialGradient></defs><rect width="${n}" height="${n}" rx="${Math.round(n * .22)}" fill="url(#g)"/></svg>`);
  const roundSvg = n => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${n}" height="${n}"><circle cx="${n / 2}" cy="${n / 2}" r="${n / 2}" fill="#fff"/></svg>`);
  for (const [d, s] of Object.entries(legacy)) {
    const dir = resolve(res, `mipmap-${d}`); mkdirSync(dir, { recursive: true });
    const inner = await sharp(logo).resize(Math.round(s * .78), Math.round(s * .78)).png().toBuffer();
    const sq = await sharp(bgSvg(s)).composite([{ input: inner, gravity: "center" }]).png().toBuffer();
    await sharp(sq).toFile(resolve(dir, "ic_launcher.png"));
    await sharp(sq).composite([{ input: roundSvg(s), blend: "dest-in" }]).png().toFile(resolve(dir, "ic_launcher_round.png"));
    const a = adaptive[d];
    const fg = await sharp(logo).resize(Math.round(a * .62), Math.round(a * .62)).png().toBuffer();
    await sharp({ create: { width: a, height: a, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: fg, gravity: "center" }]).png().toFile(resolve(dir, "ic_launcher_foreground.png"));
  }
  const vals = resolve(res, "values"); mkdirSync(vals, { recursive: true });
  writeFileSync(resolve(vals, "ic_launcher_background.xml"), `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#07090F</color>\n</resources>\n`);
  // شاشة افتتاحية بنفس أبعاد ملفات القالب
  for (const f of readdirSync(res).filter(x => x.startsWith("drawable"))) {
    const sp = resolve(res, f, "splash.png"); if (!existsSync(sp)) continue;
    const { width: W, height: H } = await sharp(sp).metadata(); const L = Math.round(Math.min(W, H) * .34);
    const lg = await sharp(logo).resize(L, L).png().toBuffer();
    await sharp({ create: { width: W, height: H, channels: 4, background: BG } }).composite([{ input: lg, gravity: "center" }]).png().toFile(sp + ".tmp"); renameSync(sp + ".tmp", sp);
  }
  console.log("Golden Go launcher icons + splash written");
} else console.warn("sharp غير مثبت: ستبقى الأيقونة الافتراضية (npm i sharp)");

// توقيع نسخة release: يُفعَّل فقط عند وجود KEYSTORE_PATH/KEYSTORE_PASSWORD/KEY_ALIAS/KEY_PASSWORD
if (process.env.KEYSTORE_PATH) {
  const gf = resolve(here, "android/app/build.gradle");
  let g = readFileSync(gf, "utf8");
  if (!g.includes("goldenRelease")) {
    const cfg = `    signingConfigs {\n        goldenRelease {\n            storeFile file(System.getenv("KEYSTORE_PATH"))\n            storePassword System.getenv("KEYSTORE_PASSWORD")\n            keyAlias System.getenv("KEY_ALIAS")\n            keyPassword System.getenv("KEY_PASSWORD")\n        }\n    }\n`;
    g = g.replace(/(\n\s*buildTypes\s*\{)/, `\n${cfg}$1`).replace(/(buildTypes\s*\{\s*release\s*\{)/, "$1\n            signingConfig signingConfigs.goldenRelease");
    writeFileSync(gf, g);
    console.log("release signing configured");
  }
}
