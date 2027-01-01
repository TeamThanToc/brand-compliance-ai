// Owner: M2 (Ownership.md). Draws every page of a stored artwork and measures it, just before Submit (ADR-071).
// It never stops a submission: a page that cannot be drawn in time is left out, and the server then asks the
// Checker to measure it (REVIEW), so a failure here is never a silent PASS.
import type { Channel, Measurement } from "@bcai/contracts";
import { DISPLAY_WIDTH } from "../../../../packages/domain/src/scoring/measured";
import { api, MOCK_MODE } from "../data/client";
import { measurePage, type PageView, type Pixels } from "./measure-page";
import { pdfjs } from "./pdf";

const TIME_LIMIT_MS = 60_000;
/** Pixels drawn per CSS pixel: whole numbers, so an edge falls on a pixel. */
const DRAWN_SCALE: Partial<Record<Channel, number>> = { social: 3, web: 2 };
const MAX_PIXELS = 6_000_000;

/** Rounded corners are fine; a transparent ground is not. */
const MAX_SEE_THROUGH = 0.01;

/** Share of pixels that are not opaque. */
function seeThrough({ data }: Pixels): number {
  let count = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i]! < 250) count++;
  return count / (data.length / 4);
}

type Draw = (canvas: HTMLCanvasElement) => Promise<{ image: Pixels; drawn: boolean }>;

async function pagesOf(blob: Blob, displayWidth: number, scale: number): Promise<{ draws: Draw[]; close: () => void }> {
  const read = (canvas: HTMLCanvasElement, width: number, height: number) => {
    canvas.width = Math.round(width);
    canvas.height = Math.round(height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("This browser cannot draw the page");
    return ctx;
  };
  if (blob.type === "application/pdf") {
    const task = (await pdfjs()).getDocument({ data: new Uint8Array(await blob.arrayBuffer()), enableXfa: false });
    const pdf = await task.promise;
    const draws = Array.from({ length: pdf.numPages }, (_, i): Draw => async (canvas) => {
      const page = await pdf.getPage(i + 1);
      const size = page.getViewport({ scale: 1 });
      const fit = Math.min((displayWidth * scale) / size.width, Math.sqrt(MAX_PIXELS / (size.width * size.height)));
      const viewport = page.getViewport({ scale: fit });
      const ctx = read(canvas, viewport.width, viewport.height);
      await page.render({ canvas, viewport }).promise;
      return { image: ctx.getImageData(0, 0, canvas.width, canvas.height), drawn: true };
    });
    return { draws, close: () => void task.destroy() };
  }
  const bitmap = await createImageBitmap(blob);
  const draw: Draw = async (canvas) => {
    const fit = Math.min(1, Math.sqrt(MAX_PIXELS / (bitmap.width * bitmap.height)));
    const ctx = read(canvas, bitmap.width * fit, bitmap.height * fit);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    // What shows through a transparent artwork depends on where it is placed, so its colours are not known here.
    if (seeThrough(image) > MAX_SEE_THROUGH) throw new Error("The artwork is partly transparent");
    return { image, drawn: fit < 1 };
  };
  return { draws: [draw], close: () => bitmap.close() };
}

/** Readings of every page this browser could draw; empty for a channel without a display width. */
export async function measureArtwork(blob: Blob, channel: Channel, timeLimitMs = TIME_LIMIT_MS): Promise<Measurement[]> {
  const displayWidth = DISPLAY_WIDTH[channel];
  if (!displayWidth) return [];
  const out: Measurement[] = [];
  const end = performance.now() + timeLimitMs;
  const { draws, close } = await pagesOf(blob, displayWidth, DRAWN_SCALE[channel] ?? 2);
  try {
    const canvas = document.createElement("canvas");
    for (const [i, draw] of draws.entries()) {
      if (performance.now() > end) break;
      try {
        const { image, drawn } = await draw(canvas);
        const view: PageView = { displayWidth, drawn };
        out.push(...measurePage(image, view).map((r) => ({ ...r, evidence: r.evidence.slice(0, 300), page: i + 1 })));
      } catch (error) {
        console.warn(`Page ${i + 1} could not be measured`, error);
      }
    }
  } finally {
    close();
  }
  return out;
}

/** Measures the stored file of a draft. The prototype's placeholder artwork is not measured. */
export async function measureVersion(versionId: string, channel: Channel): Promise<Measurement[]> {
  if (MOCK_MODE || !DISPLAY_WIDTH[channel]) return [];
  try {
    const { url } = await api.getVersionFileUrl(versionId, "inline");
    const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`The file answered ${response.status}`);
    return await measureArtwork(await response.blob(), channel);
  } catch (error) {
    console.warn("The artwork could not be measured", error);
    return [];
  }
}
