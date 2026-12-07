// Owner: Leader (Ownership.md). Files of the prototype's fake server. Uploaded files are kept in the
// browser's IndexedDB (by SHA-256), so a demo upload survives a reload; fixture versions point at the
// fictional sample PDFs served at /samples/ (vite-samples.ts) or at a drawn placeholder for PNG/JPG.
import type { MockVersion } from "./db";

const DB_NAME = "bcai.prototype.files";
const STORE = "files";

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

const memory = new Map<string, Blob>();

/** Keeps the bytes of an upload so the viewer can show them later. */
export async function putFile(sha256: string, blob: Blob): Promise<void> {
  memory.set(sha256, blob);
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(blob, sha256);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export async function getFile(sha256: string): Promise<Blob | null> {
  const hit = memory.get(sha256);
  if (hit) return hit;
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    const req = db.transaction(STORE).objectStore(STORE).get(sha256);
    req.onsuccess = () => {
      const blob = (req.result as Blob | undefined) ?? null;
      if (blob) memory.set(sha256, blob);
      resolve(blob);
    };
    req.onerror = () => resolve(null);
  });
}

export async function clearFiles(): Promise<void> {
  memory.clear();
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

/** The sample PDF that stands for a fixture file name (repository `File checks/`). */
export function sampleKeyFor(fileName: string): string {
  const n = fileName.toLowerCase();
  const kind = n.includes("standee")
    ? "standee"
    : n.includes("brochure")
      ? "brochure"
      : n.includes("carousel")
        ? "carousel"
        : "artwork";
  return `${kind}-${n.includes("fail") ? "fail" : "pass"}`;
}

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** A drawn stand-in for a PNG or JPG fixture: a fictional Nera layout with the file name. */
export function placeholderImage(v: Pick<MockVersion, "fileName" | "displayRef" | "channel">): string {
  const wide = v.channel === "web" || v.channel === "email";
  const [w, h] = wide ? [1200, 628] : [1080, 1080];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<rect width="${w}" height="${h}" fill="#0f3d2e"/>
<rect x="0" y="${h * 0.68}" width="${w}" height="${h * 0.32}" fill="#c6f432"/>
<circle cx="${w * 0.84}" cy="${h * 0.3}" r="${h * 0.18}" fill="#1f6b4f"/>
<text x="${w * 0.06}" y="${h * 0.14}" font-family="Inter, Arial, sans-serif" font-size="${h * 0.05}" font-weight="700" fill="#c6f432">nera</text>
<text x="${w * 0.06}" y="${h * 0.36}" font-family="Inter, Arial, sans-serif" font-size="${h * 0.075}" font-weight="700" fill="#ffffff">Spend smart. Earn more.</text>
<text x="${w * 0.06}" y="${h * 0.46}" font-family="Inter, Arial, sans-serif" font-size="${h * 0.035}" fill="#d6e8df">Fictional sample artwork for the prototype</text>
<text x="${w * 0.06}" y="${h * 0.8}" font-family="Inter, Arial, sans-serif" font-size="${h * 0.035}" font-weight="600" fill="#0f3d2e">${esc(v.displayRef)}</text>
<text x="${w * 0.06}" y="${h * 0.88}" font-family="JetBrains Mono, monospace" font-size="${h * 0.028}" fill="#0f3d2e">${esc(v.fileName)}</text>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** A link the viewer can open: the uploaded bytes, the sample PDF, or the drawn placeholder. */
export async function fileUrlFor(v: MockVersion): Promise<string> {
  const blob = await getFile(v.sha256);
  if (blob) return URL.createObjectURL(blob);
  if (v.mime === "application/pdf") return `/samples/${sampleKeyFor(v.fileName)}.pdf`;
  return placeholderImage(v);
}
