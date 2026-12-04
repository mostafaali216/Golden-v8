const MODEL = "gemini-3.8-flash";
const LABEL_FIELDS = ["brand", "model", "serial"];

function dataUrl(buffer, mime) {
  return `data:${mime};base64,${Buffer.from(buffer).toString("base64")}`;
}

function readJson(text) {
  const raw = String(text || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const first = raw.indexOf("{");
  const last = raw.lastIndexOf("}");
  if (first < 0 || last <= first) throw new Error("استجابة القراءة لم تحتوِ بيانات منظمة");
  return JSON.parse(raw.slice(first, last + 1));
}

export async function extractSerialLabel({ image, mime, examples = [] }) {
  const apiUrl = String(process.env.MANUS_API_URL || "").replace(/\/+$/, "");
  const apiKey = process.env.MANUS_API_KEY;
  if (!apiUrl || !apiKey) throw new Error("خدمة قراءة الملصق غير متاحة حاليًا");

  const content = [{
    type: "text",
    text: "اقرأ ملصق تعريف جهاز منزلي من الصورة الأخيرة فقط. استخرج الماركة والموديل ورقم السيريال كما هي مطبوعة، ولا تخمّن القيم غير الواضحة. الصور السابقة أمثلة توجيهية لمواضع الحقول، وليست بيانات الصورة الحالية. أعد كائن JSON فقط بهذه المفاتيح النصية: brand, model, serial, confidence, note. اجعل confidence رقمًا بين 0 و1، واستخدم نصًا فارغًا للقيمة التي لم تستطع قراءتها.",
  }];
  for (const [index, example] of examples.slice(0, 3).entries()) {
    const regions = (Array.isArray(example.regions) ? example.regions : []).map(region => `${region.field}: x=${Math.round(region.x * 100)}%, y=${Math.round(region.y * 100)}%, width=${Math.round(region.w * 100)}%, height=${Math.round(region.h * 100)}%`).join("; ");
    content.push({ type: "text", text: `مثال توجيهي ${index + 1}. الماركة: ${example.brandExample}; الموديل: ${example.modelExample}; السيريال: ${example.serialExample}. مواضع الحقول المعلّمة في صورة المثال (نسبية إلى أبعادها): ${regions || "غير متاحة"}.` });
    if (example.image && example.mime) content.push({ type: "image_url", image_url: { url: dataUrl(example.image, example.mime), detail: "auto" } });
  }
  content.push({ type: "text", text: "الصورة المطلوب قراءتها:" });
  content.push({ type: "image_url", image_url: { url: dataUrl(image, mime), detail: "auto" } });

  let response;
  try {
    response = await fetch(`${apiUrl}/v1/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: MODEL, max_tokens: 600, messages: [{ role: "user", content }] }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new Error("تعذر الاتصال بخدمة قراءة الملصق؛ احتفظ بالصورة واكتب القيم يدويًا");
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.error) {
    const detail = String(payload.error?.message || payload.message || "");
    if (/credit|balance|quota/i.test(detail)) throw new Error("خدمة الذكاء الاصطناعي غير متاحة بسبب الرصيد أو الحصة؛ اكتب القيم يدويًا");
    throw new Error("تعذر قراءة الملصق آليًا؛ راجع الصورة واكتب القيم يدويًا");
  }
  const text = payload.choices?.[0]?.message?.content;
  if (typeof text !== "string" || !text.trim()) throw new Error("لم تُرجع خدمة القراءة نتيجة؛ اكتب القيم يدويًا");
  let parsed;
  try { parsed = readJson(text); }
  catch { throw new Error("تعذر فهم نتيجة القراءة؛ اكتب القيم يدويًا"); }
  const values = Object.fromEntries(LABEL_FIELDS.map(key => [key, String(parsed[key] ?? "").trim().slice(0, key === "serial" ? 180 : 120)]));
  const confidence = Math.max(0, Math.min(1, Number(parsed.confidence) || 0));
  if (!values.brand && !values.model && !values.serial) throw new Error("لم أتمكن من قراءة بيانات واضحة من الصورة؛ جرّب صورة أقرب أو اكتبها يدويًا");
  return { ...values, confidence, note: String(parsed.note || "").slice(0, 240), modelId: MODEL };
}
