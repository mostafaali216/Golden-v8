import test from "node:test";
import assert from "node:assert/strict";
import { extractSerialLabel } from "../lib/serial_ai.js";

test("محلل الملصق يرسل صورة وأمثلة إلى نموذج الرؤية ويعيد الحقول المنظمة", async () => {
  const oldFetch = globalThis.fetch, oldUrl = process.env.MANUS_API_URL, oldKey = process.env.MANUS_API_KEY;
  let request;
  process.env.MANUS_API_URL = "https://manus.test";
  process.env.MANUS_API_KEY = "test-only";
  globalThis.fetch = async (url, options) => {
    request = { url, body: JSON.parse(options.body), authorization: options.headers.Authorization };
    return new Response(JSON.stringify({ choices: [{ message: { content: '{"brand":"LG","model":"DualCool","serial":"SN-12345","confidence":0.92,"note":"واضح"}' } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    const result = await extractSerialLabel({ image: Buffer.alloc(200, 1), mime: "image/png", examples: [{ brandExample: "LG", modelExample: "DualCool", serialExample: "SN-0000", regions: [{ field: "serial", x: 0.1, y: 0.2, w: 0.4, h: 0.1 }], mime: "image/png", image: Buffer.alloc(200, 2) }] });
    assert.equal(request.url, "https://manus.test/v1/chat/completions");
    assert.equal(request.body.model, "gemini-3.8-flash");
    assert.equal(request.authorization, "Bearer test-only");
    assert.equal(request.body.messages[0].content.filter(x => x.type === "image_url").length, 2);
    assert.equal(result.brand, "LG"); assert.equal(result.model, "DualCool"); assert.equal(result.serial, "SN-12345"); assert.equal(result.confidence, 0.92);
  } finally {
    globalThis.fetch = oldFetch;
    if (oldUrl === undefined) delete process.env.MANUS_API_URL; else process.env.MANUS_API_URL = oldUrl;
    if (oldKey === undefined) delete process.env.MANUS_API_KEY; else process.env.MANUS_API_KEY = oldKey;
  }
});

test("محلل الملصق يفشل بوضوح عندما لا تتوفر بيانات الخدمة", async () => {
  const oldUrl = process.env.MANUS_API_URL, oldKey = process.env.MANUS_API_KEY;
  delete process.env.MANUS_API_URL; delete process.env.MANUS_API_KEY;
  try { await assert.rejects(extractSerialLabel({ image: Buffer.alloc(200), mime: "image/jpeg" }), /غير متاحة/); }
  finally { if (oldUrl !== undefined) process.env.MANUS_API_URL = oldUrl; if (oldKey !== undefined) process.env.MANUS_API_KEY = oldKey; }
});
