// Minimal Gemini REST helpers for the Node spikes (no SDK). Key comes from GEMINI_API_KEY.
import { sleep } from "./lib.mjs";

export const GEMINI = "https://generativelanguage.googleapis.com";

export function key() {
  const k = process.env.GEMINI_API_KEY;
  if (!k) throw new Error("GEMINI_API_KEY is not set (put it in spikes/.env; never commit it)");
  return k;
}

export const model = () => process.argv.includes("--model") ? process.argv[process.argv.indexOf("--model") + 1] : process.env.GEMINI_MODEL ?? "gemini-2.5-flash";

/** Quota details from a 429 body: which limit was hit and its value. */
export function quotaInfo(body) {
  const details = body?.error?.details ?? [];
  const violations = details.flatMap((d) => d.violations ?? []).map((v) => ({ metric: v.quotaMetric, id: v.quotaId, value: v.quotaValue, dims: v.quotaDimensions }));
  const retry = details.find((d) => d.retryDelay)?.retryDelay;
  return { violations, retryDelay: retry };
}

/** generateContent with up to `tries` attempts on 429/5xx, honouring the provider's retry hint. */
export async function generate(body, { tries = 4, mdl = model() } = {}) {
  for (let attempt = 1; ; attempt++) {
    const t = performance.now();
    const res = await fetch(`${GEMINI}/v1beta/models/${mdl}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": key(), "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const ms = Math.round(performance.now() - t);
    const json = await res.json();
    if (res.ok) return { ok: true, ms, attempt, json, text: json?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "" };
    const q = quotaInfo(json);
    if ((res.status === 429 || res.status >= 500) && attempt < tries) {
      const wait = q.retryDelay ? parseFloat(q.retryDelay) * 1000 + 500 : 2 ** attempt * 2000;
      console.log(`  HTTP ${res.status} (attempt ${attempt}); waiting ${Math.round(wait / 1000)} s${q.violations.length ? `; quota: ${JSON.stringify(q.violations)}` : ""}`);
      await sleep(wait);
      continue;
    }
    return { ok: false, ms, attempt, status: res.status, error: json?.error?.message, quota: q };
  }
}
