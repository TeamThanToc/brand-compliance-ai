// Owner: Leader (Ownership.md). Lazy pdf.js (NFR-PERF-06). Used by the artwork viewer, the upload page
// count (ADR-054) and guideline text extraction in the browser (FR-RULE-01).
// NFR-SEC-05 / Cybersecurity T8 ask for `isEvalSupported: false`. pdf.js 6 removed that option together
// with its eval code path (no `new Function` in pdf.mjs or the worker), so no PDF can trigger eval.
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist";

let lib: Promise<typeof import("pdfjs-dist")> | null = null;

export function pdfjs() {
  lib ??= Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url")]).then(([m, worker]) => {
    m.GlobalWorkerOptions.workerSrc = worker.default;
    return m;
  });
  return lib;
}

let preloaded = false;

/**
 * Loads pdf.js and warms its worker file while the browser is idle, so the first artwork of a campaign
 * appears sooner (bug report item 3: 4.7–7.2 s on production). Safe to call many times.
 */
export function preloadPdfjs() {
  if (preloaded || typeof window === "undefined") return;
  preloaded = true;
  const start = () =>
    void pdfjs()
      .then((m) => {
        const link = document.createElement("link");
        link.rel = "prefetch";
        link.href = String(m.GlobalWorkerOptions.workerSrc);
        document.head.append(link);
      })
      .catch(() => {
        preloaded = false;
      });
  if ("requestIdleCallback" in window) window.requestIdleCallback(start, { timeout: 3000 });
  else setTimeout(start, 1500);
}

const docs = new Map<string, Promise<PDFDocumentProxy>>();

/** Opens a PDF by URL once and keeps it for the session. */
export function openPdf(url: string): Promise<PDFDocumentProxy> {
  let p = docs.get(url);
  if (!p) {
    p = pdfjs().then((m) => m.getDocument({ url, enableXfa: false }).promise);
    p.catch(() => docs.delete(url));
    docs.set(url, p);
  }
  return p;
}

async function withBytes<T>(file: Blob, fn: (doc: PDFDocumentProxy) => Promise<T>): Promise<T> {
  const m = await pdfjs();
  const task: PDFDocumentLoadingTask = m.getDocument({ data: new Uint8Array(await file.arrayBuffer()), enableXfa: false });
  try {
    return await fn(await task.promise);
  } finally {
    void task.destroy();
  }
}

/** Page count as the browser reports it (advisory, ADR-054). */
export function pdfPageCount(file: Blob): Promise<number> {
  return withBytes(file, async (doc) => doc.numPages);
}

/** Text of every page, lines kept (FR-RULE-01: the browser extracts, the server never parses PDFs). */
export function pdfPageTexts(file: Blob, onProgress?: (done: number, total: number) => void): Promise<string[]> {
  return withBytes(file, async (doc) => {
    const out: string[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      out.push(
        tc.items
          .map((it) => ("str" in it ? it.str + (it.hasEOL ? "\n" : "") : ""))
          .join("")
          .normalize("NFC"),
      );
      onProgress?.(i, doc.numPages);
    }
    return out;
  });
}

/** The real type of a file from its first bytes, not its name (FR-ASSET-01). */
export async function sniffMime(file: Blob): Promise<"image/png" | "image/jpeg" | "application/pdf" | null> {
  const b = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return "application/pdf";
  return null;
}
