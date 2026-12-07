// Spike Worker for S1, S2, S5, S6, S8. Throwaway code: no product logic lives here.
import { Hono } from "hono";
import { neon, Pool } from "@neondatabase/serverless";
import { hashPassword, verifyPassword } from "better-auth/crypto";

type Env = {
  BUCKET: R2Bucket;
  WORK: Queue<Msg>;
  SPIKE_TOKEN?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  DATABASE_URL?: string;
  WATCHDOG_DELAY_S?: string;
  BREVO_API_KEY?: string;
  BREVO_SENDER?: string;
};

type Msg =
  | { type: "score"; id: string; sentAt: number }
  | { type: "watchdog"; id: string; sentAt: number }
  | { type: "retrytest"; id: string; sentAt: number };

const GEMINI = "https://generativelanguage.googleapis.com";
const app = new Hono<{ Bindings: Env }>();

// Liveness only: never touches the database (ADR-035).
app.get("/api/health", (c) => c.json({ ok: true, time: new Date().toISOString() }));

// Every spike route needs the token, so a deployed spike cannot be abused to burn CPU, storage or email.
app.use("/api/s*", async (c, next) => {
  if (!c.env.SPIKE_TOKEN || c.req.header("x-spike-token") !== c.env.SPIKE_TOKEN) {
    return c.json({ error: "missing or wrong x-spike-token" }, 401);
  }
  await next();
});

// ---------- S1: stream an upload to R2 with the browser's SHA-256 checked by R2 ----------
app.put("/api/s1/upload/:id", async (c) => {
  const len = c.req.header("content-length");
  if (!len) return c.json({ ok: false, error: "content-length required" }, 411);
  const sha256 = c.req.query("sha256");
  try {
    const obj = await c.env.BUCKET.put(`s1/${c.req.param("id")}`, c.req.raw.body, {
      sha256: sha256 || undefined,
      httpMetadata: { contentType: c.req.header("content-type") ?? "application/octet-stream" },
    });
    return c.json({ ok: true, size: obj?.size, checksums: obj?.checksums.toJSON() });
  } catch (e) {
    return c.json({ ok: false, error: String(e) }, 400);
  }
});

// What the release gate would read: the checksum R2 stored, without downloading the file.
app.get("/api/s1/head/:id", async (c) => {
  const obj = await c.env.BUCKET.head(`s1/${c.req.param("id")}`);
  if (!obj) return c.json({ ok: false, error: "not found" }, 404);
  return c.json({ ok: true, size: obj.size, checksums: obj.checksums.toJSON() });
});

// ---------- S2: queue consumer -> Gemini Files API -> three calls; watchdog; retry delay ----------
app.post("/api/s2/submit/:id", async (c) => {
  const id = c.req.param("id");
  const sentAt = Date.now();
  const delaySeconds = Number(c.env.WATCHDOG_DELAY_S ?? "600");
  await c.env.WORK.send({ type: "score", id, sentAt });
  await c.env.WORK.send({ type: "watchdog", id, sentAt }, { delaySeconds });
  return c.json({ ok: true, id, watchdogInSeconds: delaySeconds });
});

app.post("/api/s2/retrytest/:id", async (c) => {
  const id = c.req.param("id");
  await c.env.WORK.send({ type: "retrytest", id, sentAt: Date.now() });
  return c.json({ ok: true, id });
});

app.get("/api/s2/result/:id", async (c) => {
  const id = c.req.param("id");
  const read = async (k: string) => {
    const o = await c.env.BUCKET.get(k);
    return o ? await o.json() : null;
  };
  return c.json({
    score: await read(`s2/${id}.score.json`),
    watchdog: await read(`s2/${id}.watchdog.json`),
    retry: await read(`s2/${id}.retry.json`),
    error: await read(`s2/${id}.error.json`),
  });
});

async function putJson(env: Env, key: string, value: unknown) {
  await env.BUCKET.put(key, JSON.stringify(value), { httpMetadata: { contentType: "application/json" } });
}

async function score(env: Env, id: string) {
  if (!env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY not set");
  const obj = await env.BUCKET.get(`s1/${id}`);
  if (!obj) throw new Error(`s1/${id} not found in R2; upload it first`);
  const mime = obj.httpMetadata?.contentType ?? "application/pdf";
  const auth = { "x-goog-api-key": env.GEMINI_API_KEY };
  const t0 = Date.now();

  // Resumable upload, step 1: start.
  const start = await fetch(`${GEMINI}/upload/v1beta/files`, {
    method: "POST",
    headers: {
      ...auth,
      "X-Goog-Upload-Protocol": "resumable",
      "X-Goog-Upload-Command": "start",
      "X-Goog-Upload-Header-Content-Length": String(obj.size),
      "X-Goog-Upload-Header-Content-Type": mime,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ file: { display_name: `spike-${id}` } }),
  });
  const uploadUrl = start.headers.get("x-goog-upload-url");
  if (!uploadUrl) throw new Error(`upload start failed: ${start.status} ${await start.text()}`);

  // Step 2: stream the R2 body straight through (no buffering, no base64).
  const { readable, writable } = new FixedLengthStream(obj.size);
  const piping = obj.body.pipeTo(writable);
  const up = await fetch(uploadUrl, {
    method: "POST",
    headers: { "Content-Length": String(obj.size), "X-Goog-Upload-Offset": "0", "X-Goog-Upload-Command": "upload, finalize" },
    body: readable,
  });
  await piping;
  if (!up.ok) throw new Error(`upload failed: ${up.status} ${await up.text()}`);
  let file = ((await up.json()) as any).file;

  for (let i = 0; i < 20 && file.state === "PROCESSING"; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    file = await (await fetch(`${GEMINI}/v1beta/${file.name}`, { headers: auth })).json();
  }
  const uploadMs = Date.now() - t0;

  const model = env.GEMINI_MODEL ?? "gemini-2.5-flash";
  const checks = ["01 foreign logos", "02 brand guideline", "03 MAS advertising rules"];
  const calls = await Promise.all(
    checks.map(async (check) => {
      const s = Date.now();
      const r = await fetch(`${GEMINI}/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { ...auth, "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                { file_data: { mime_type: file.mimeType, file_uri: file.uri } },
                { text: `Spike only. For check "${check}", give this marketing asset a compliance score from 0 to 100 and one sentence of reason.` },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: "application/json",
            responseSchema: {
              type: "OBJECT",
              properties: { score: { type: "INTEGER" }, reason: { type: "STRING" } },
              required: ["score", "reason"],
            },
          },
        }),
      });
      const body: any = await r.json();
      return {
        check,
        status: r.status,
        ms: Date.now() - s,
        output: body?.candidates?.[0]?.content?.parts?.[0]?.text?.slice(0, 300),
        usage: body?.usageMetadata,
        error: body?.error?.message,
      };
    }),
  );

  const del = await fetch(`${GEMINI}/v1beta/${file.name}`, { method: "DELETE", headers: auth });
  return {
    model,
    fileName: file.name,
    fileState: file.state,
    createTime: file.createTime,
    expirationTime: file.expirationTime,
    sizeBytes: obj.size,
    uploadMs,
    calls,
    deleteStatus: del.status,
    totalMs: Date.now() - t0,
  };
}

// ---------- S5: Neon from a Worker: one-shot HTTP query, then an interactive transaction ----------
app.get("/api/s5/db", async (c) => {
  if (!c.env.DATABASE_URL) return c.json({ ok: false, error: "DATABASE_URL not set" }, 500);
  const t0 = Date.now();
  const sql = neon(c.env.DATABASE_URL);
  const [row] = await sql`select now() as now`;
  const httpMs = Date.now() - t0;

  const t1 = Date.now();
  const pool = new Pool({ connectionString: c.env.DATABASE_URL });
  const client = await pool.connect();
  let n = -1;
  try {
    await client.query("BEGIN");
    await client.query("CREATE TEMP TABLE spike_t (id int primary key, n int) ON COMMIT DROP");
    await client.query("INSERT INTO spike_t VALUES (1, 0)");
    await client.query("SELECT * FROM spike_t WHERE id = 1 FOR UPDATE");
    await client.query("UPDATE spike_t SET n = n + 1 WHERE id = 1");
    n = (await client.query("SELECT n FROM spike_t WHERE id = 1")).rows[0].n;
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    return c.json({ ok: false, error: String(e) }, 500);
  } finally {
    client.release();
    c.executionCtx.waitUntil(pool.end());
  }
  return c.json({ ok: n === 1, dbNow: row.now, httpQueryMs: httpMs, transactionMs: Date.now() - t1 });
});

// ---------- S6: send one email from the Worker through Brevo's HTTP API ----------
app.post("/api/s6/email", async (c) => {
  const to = c.req.query("to");
  if (!to || !c.env.BREVO_API_KEY || !c.env.BREVO_SENDER) return c.json({ ok: false, error: "need ?to=, BREVO_API_KEY, BREVO_SENDER" }, 400);
  const r = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": c.env.BREVO_API_KEY, "Content-Type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      sender: { email: c.env.BREVO_SENDER, name: "BCAI spike" },
      to: [{ email: to }],
      subject: "BCAI spike S6: test release notification",
      htmlContent: "<p>Test message from the Brand Compliance AI spike Worker. No action needed.</p>",
    }),
  });
  return c.json({ ok: r.ok, status: r.status, body: await r.text() }, r.ok ? 200 : 502);
});

// ---------- S8: password hashing cost inside the Worker ----------
const PW = "correct horse battery staple 42";

app.post("/api/s8/better-auth", async (c) => {
  try {
    const hash = await hashPassword(PW);
    const ok = await verifyPassword({ hash, password: PW });
    return c.json({ ok, hashLength: hash.length });
  } catch (e) {
    return c.json({ ok: false, error: String(e) }, 500);
  }
});

app.post("/api/s8/pbkdf2", async (c) => {
  const iterations = Number(c.req.query("iter") ?? "100000");
  try {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(PW), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
    return c.json({ ok: true, iterations, bytes: bits.byteLength });
  } catch (e) {
    return c.json({ ok: false, iterations, error: String(e) }, 500);
  }
});

export default {
  fetch: app.fetch,

  async queue(batch: MessageBatch<Msg>, env: Env) {
    for (const msg of batch.messages) {
      const m = msg.body;
      const receivedAt = Date.now();
      try {
        if (m.type === "score") {
          const result = await score(env, m.id);
          await putJson(env, `s2/${m.id}.score.json`, { ...result, queueLagMs: receivedAt - m.sentAt, attempts: msg.attempts });
          msg.ack();
        } else if (m.type === "watchdog") {
          const done = await env.BUCKET.head(`s2/${m.id}.score.json`);
          await putJson(env, `s2/${m.id}.watchdog.json`, {
            firedAfterSeconds: Math.round((receivedAt - m.sentAt) / 1000),
            scoreWasDone: !!done,
            wouldMarkScoringFailed: !done,
          });
          msg.ack();
        } else if (m.type === "retrytest") {
          if (msg.attempts === 1) {
            await putJson(env, `s2/${m.id}.retry.json`, { firstAttemptAt: receivedAt });
            msg.retry({ delaySeconds: 30 });
          } else {
            const first = (await (await env.BUCKET.get(`s2/${m.id}.retry.json`))?.json()) as any;
            await putJson(env, `s2/${m.id}.retry.json`, {
              ...first,
              secondAttemptAt: receivedAt,
              retryGapSeconds: Math.round((receivedAt - (first?.firstAttemptAt ?? receivedAt)) / 1000),
              attempts: msg.attempts,
            });
            msg.ack();
          }
        }
      } catch (e) {
        console.error(JSON.stringify({ spike: "S2", id: m.id, type: m.type, attempts: msg.attempts, error: String(e) }));
        await putJson(env, `s2/${m.id}.error.json`, { type: m.type, attempts: msg.attempts, error: String(e) });
        msg.retry({ delaySeconds: 10 * msg.attempts });
      }
    }
  },
};
