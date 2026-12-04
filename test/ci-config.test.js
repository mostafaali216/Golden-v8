import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
test("إعدادات GitHub Actions و electron-builder سليمة", () => {
  const r = spawnSync(process.execPath, ["scripts/check-ci.mjs"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});
