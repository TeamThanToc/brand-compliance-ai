// Owner: M2 (Ownership.md). Test helpers for the scoring job: a scripted provider and a Nera sample version
// (fictional data only, ADR-022).
import type { CheckType, Intent } from "@bcai/contracts";
import type { ScoringRule } from "./domain.js";
import { LlmError, type GenerateRequest, type GenerateResult, type LlmProvider } from "../provider.js";
import type { ComparedOutput } from "./output.js";
import type { RunRow, ScoringVersion } from "./store.js";

export const NF_LG_09 =
  "Không đặt logo, nhãn hiệu hoặc biểu tượng của bên thứ ba cạnh logo Nera Finance khi chưa có thỏa thuận đồng thương hiệu được phê duyệt.";

export const SAMPLE_RULES: ScoringRule[] = [
  { id: "r-lg09", code: "NF-LG-09", checkType: "logo", status: "approved", appliesTo: "asset", channels: [], intents: [], severity: "blocking", needsManual: false, standardText: NF_LG_09 },
  { id: "r-lg04", code: "NF-LG-04", checkType: "logo", status: "approved", appliesTo: "asset", channels: [], intents: [], severity: "major", needsManual: true, standardText: "Logo Nera Finance có chiều rộng tối thiểu 24 mm trên ấn phẩm in và 120 px trên màn hình." },
  { id: "r-ad03", code: "NF-AD-03", checkType: "brand", status: "approved", appliesTo: "asset", channels: [], intents: [], severity: "major", needsManual: false, standardText: "Mọi lãi suất phải ghi rõ kỳ hạn, điều kiện áp dụng và ngày hiệu lực." },
  { id: "r-fsg", code: "FSG-03-5.3", checkType: "mas", status: "approved", appliesTo: "asset", channels: [], intents: [], severity: "major", needsManual: false, standardText: "An advertisement should not be misleading on its own and should present key risks and conditions prominently." },
];

export function sampleVersion(id: string, extra: Partial<ScoringVersion> = {}): ScoringVersion {
  return {
    id,
    status: "scoring",
    channel: "social",
    intent: "product_offer" as Intent,
    caption: "Nera Saver: 3.1% p.a. for 12 months. T&Cs apply.",
    sha256: id.padEnd(64, "0"),
    pageCount: 1,
    claims: [{ text: "3.1% p.a.", hasSource: true, limits: "12 months" }],
    measurements: [{ rule: "NF-LG-04", result: "pass", evidence: "The horizontal logo is 178.0 CSS px wide at a display width of 360 px; the minimum is 160.", page: 1 }],
    packRules: SAMPLE_RULES,
    statusChangedAt: new Date("2026-12-07T10:00:00Z"),
    packKey: "NF-PACK-SG-DIGITAL@1.0.0",
    ...extra,
  };
}

let runSeq = 0;
export function pendingRuns(versionId: string, checks: CheckType[] = ["logo", "brand", "mas"], round = 1): RunRow[] {
  return checks.map((checkType) => ({
    id: `run-${++runSeq}`,
    versionId,
    checkType,
    round,
    status: "pending",
    attempts: 0,
    leaseUntil: null,
    errorCode: null,
    createdAt: new Date("2026-12-07T10:00:00Z"),
    settledAt: null,
  }));
}

/** An answer that finds nothing. It fits every check: Check 01 drops the lists of the comparison. */
export function cleanOutput(extra: Partial<ComparedOutput> = {}): ComparedOutput {
  return { printed_numbers: [], conditions: [], promises: [], model_score: 90, reason: "No problem found against the rules given.", uncertainty: "low", findings: [], unreadable_areas: [], suspected_injection: false, detected_marks: [], ...extra };
}

export type Script = (req: GenerateRequest, call: number) => ComparedOutput | string | LlmError | Promise<ComparedOutput | string | LlmError>;

/** A provider whose answers come from `script`; it records uploads, deletes and calls. */
export function scriptedProvider(script: Script = () => cleanOutput(), modelId = "gemini-2.5-flash") {
  const log = { uploads: 0, deletes: [] as string[], calls: [] as GenerateRequest[], inFlight: 0, maxInFlight: 0 };
  const provider: LlmProvider = {
    name: "gemini",
    modelId,
    async uploadFile(input) {
      log.uploads++;
      return { ref: `files/f${log.uploads}`, uri: `https://provider.example.com/files/f${log.uploads}`, mimeType: input.mimeType, expiresAt: null };
    },
    async deleteFile(ref) {
      log.deletes.push(ref);
    },
    async generate(req): Promise<GenerateResult> {
      log.calls.push(req);
      log.inFlight++;
      log.maxInFlight = Math.max(log.maxInFlight, log.inFlight);
      try {
        await new Promise((r) => setTimeout(r, 1));
        const out = await script(req, log.calls.length);
        if (out instanceof LlmError) throw out;
        const text = typeof out === "string" ? out : JSON.stringify(out);
        let json: unknown;
        try {
          json = JSON.parse(text);
        } catch {
          throw new LlmError("invalid_output", "not JSON", { transient: true });
        }
        return { text, json, modelId, usage: { inputTokens: 1000, outputTokens: 100 }, finishReason: "STOP" };
      } finally {
        log.inFlight--;
      }
    },
  };
  return { provider, log };
}

/** Which check a request is for, from its static instructions. */
export function checkOf(req: GenerateRequest): CheckType {
  if (req.system.includes("CHECK 01")) return "logo";
  if (req.system.includes("CHECK 02")) return "brand";
  return "mas";
}
