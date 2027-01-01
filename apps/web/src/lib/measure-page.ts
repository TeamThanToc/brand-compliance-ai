// Owner: M2 (Ownership.md). Measures one rendered page against the pixel rules of NF-BG v1.0 that a language
// model cannot judge (ADR-071): logo size, clear space and colour, panel colours and text contrast.
// Pure: pixels in, one reading per rule out. What it cannot locate is `unknown`, never `pass`.
import type { MeasuredRuleCode, MeasurementResult } from "../../../../packages/domain/src/scoring/measured";

export type Pixels = Pick<ImageData, "data" | "width" | "height">;
export interface Reading {
  rule: MeasuredRuleCode;
  result: MeasurementResult;
  evidence: string;
}
export interface PageView {
  /** Width at which people see the page, in CSS px. Never the file's own width or the preview zoom. */
  displayWidth: number;
  /** The page was drawn from a PDF, so its edges may be off by one drawn pixel. */
  drawn: boolean;
}

type RGB = readonly [number, number, number];
interface Box { left: number; right: number; top: number; bottom: number }

/** NF-VI-01 (Ink, Teal, Lime, Mist, Paper) and the Growth Teal of NF-VI-02. */
const INK: RGB = [16, 35, 57];
const PAPER: RGB = [255, 255, 255];
const PALETTE: readonly RGB[] = [INK, [0, 108, 91], [169, 231, 74], [233, 245, 240], PAPER, [0, 142, 131]];

const MIN_WIDTH = { horizontal: 160, stacked: 144 } as const; // NF-LG-04, CSS px
const LARGE_TEXT_RATIO = 3; // NF-VI-03
const TEXT_RATIO = 4.5;
const LARGE_CAP_HEIGHT = 17; // 18 pt = 24 CSS px; a capital is about 0.7 of it
const MIN_PANEL_SHARE = 0.05;
const MIN_GLYPHS = 8;
/** Nearer to the panel's colour than this is compression noise, not lettering (0–255 per channel). */
const MIN_TEXT_DISTANCE = 48;

const distance = (a: RGB, b: RGB) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const hex = (c: RGB) => "#" + c.map((n) => Math.round(n).toString(16).padStart(2, "0")).join("").toUpperCase();
/** How far `c` is from the nearest mix of `a` and `b`. */
function distanceToBlend(c: RGB, a: RGB, b: RGB) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
  const length = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
  const t = length ? ((c[0] - a[0]) * d[0] + (c[1] - a[1]) * d[1] + (c[2] - a[2]) * d[2]) / length : 0;
  return distance(c, mix(a, b, Math.min(1, Math.max(0, t))));
}

function luminance(c: RGB) {
  const [r, g, b] = c.map((n) => (n / 255 <= 0.04045 ? n / 255 / 12.92 : ((n / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** WCAG 2.2 contrast ratio. */
export function contrast(a: RGB, b: RGB) {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const reader = ({ data, width }: Pixels) => (x: number, y: number): RGB => {
  const i = 4 * (y * width + x);
  return [data[i]!, data[i + 1]!, data[i + 2]!];
};

/** Connected areas (8 neighbours) of the pixels `inside` accepts. */
function areas(window: Box, inside: (x: number, y: number) => boolean) {
  const w = window.right - window.left + 1;
  const h = window.bottom - window.top + 1;
  const seen = new Uint8Array(w * h);
  const out: { box: Box; size: number; pixels: number[] }[] = [];
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || !inside(window.left + (start % w), window.top + Math.floor(start / w))) continue;
    const pixels = [start];
    seen[start] = 1;
    const box = { left: w, right: 0, top: h, bottom: 0 };
    for (let k = 0; k < pixels.length; k++) {
      const x = pixels[k]! % w;
      const y = (pixels[k]! - x) / w;
      box.left = Math.min(box.left, x);
      box.right = Math.max(box.right, x);
      box.top = Math.min(box.top, y);
      box.bottom = Math.max(box.bottom, y);
      for (let ny = Math.max(0, y - 1); ny <= Math.min(h - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(w - 1, x + 1); nx++) {
          const n = ny * w + nx;
          if (seen[n] || !inside(window.left + nx, window.top + ny)) continue;
          seen[n] = 1;
          pixels.push(n);
        }
      }
    }
    out.push({
      box: { left: box.left + window.left, right: box.right + window.left, top: box.top + window.top, bottom: box.bottom + window.top },
      size: pixels.length,
      pixels: pixels.map((p) => (Math.floor(p / w) + window.top) * 65536 + (p % w) + window.left),
    });
  }
  return out;
}

// ------------------------------------------------------------------ Logo (NF-LG-03, NF-LG-04, NF-LG-11)

interface Lockup { kind: "horizontal" | "stacked"; symbolHeight: number; box: Box; gaps: { left: number; right: number; above: number; below: number } }

/** The Nera lockup in the page header, on the page itself or on a light plate over a photo. */
function findLockup(image: Pixels): Lockup | string {
  const { data, width: w, height: h } = image;
  const marked = (x: number, y: number) => {
    const i = 4 * (y * w + x);
    return data[i + 3]! > 200 && Math.min(data[i]!, data[i + 1]!, data[i + 2]!) < 180;
  };
  // The right of the header holds the carousel's page counter, so it is left out.
  const header: Box = { left: 0, right: Math.floor(w * (w > h ? 0.55 : 0.8)) - 1, top: 0, bottom: Math.floor(h * 0.33) };
  let spanOf = (_y: number): [number, number] => [header.left, header.right];
  let [top, bottom] = [header.top, header.bottom];

  let firstRowMarked = false;
  for (let x = header.left; x <= header.right; x++) firstRowMarked ||= marked(x, 0);
  if (firstRowMarked) {
    const light = (x: number, y: number) => Math.min(...reader(image)(x, y)) >= 225;
    const plate = areas(header, light).sort((a, b) => b.size - a.size)[0];
    if (!plate) return "No light header or plate was found behind the logo.";
    const spans = new Map<number, [number, number]>();
    for (const p of plate.pixels) {
      const [x, y] = [p % 65536, Math.floor(p / 65536)];
      const span = spans.get(y);
      spans.set(y, span ? [Math.min(span[0], x), Math.max(span[1], x)] : [x, x]);
    }
    spanOf = (y) => spans.get(y) ?? [0, -1];
    [top, bottom] = [plate.box.top, plate.box.bottom];
  }

  const rows: Box[] = [];
  for (let y = top; y <= bottom; y++) {
    const [from, to] = spanOf(y);
    let [left, right] = [w, -1];
    for (let x = from; x <= to; x++) {
      if (!marked(x, y)) continue;
      left = Math.min(left, x);
      right = x;
    }
    if (right - left < 1) continue;
    const last = rows.at(-1);
    if (last && last.bottom + 1 === y) Object.assign(last, { bottom: y, left: Math.min(left, last.left), right: Math.max(right, last.right) });
    else rows.push({ top: y, bottom: y, left, right });
  }
  const [first, second] = rows;
  if (!first) return "No logo was found in the header.";
  const symbolHeight = first.bottom - first.top + 1;
  const aspect = (first.right - first.left + 1) / symbolHeight;
  const stacked = aspect > 0.85 && aspect < 1.25 && !!second && second.top - first.bottom < symbolHeight / 3
    && second.left < first.left && second.right > first.right && second.bottom - second.top < symbolHeight / 2;
  if (!stacked && (aspect < 4.8 || aspect > 6.1)) return `The header does not hold one undistorted Nera logo (width ${aspect.toFixed(1)} times its height).`;

  const box = stacked ? second : first;
  const below = rows.slice(stacked ? 2 : 1).find((r) => r.left <= box.right && r.right >= box.left);
  const spans = Array.from({ length: box.bottom - first.top + 1 }, (_, i) => spanOf(first.top + i)).filter(([a, b]) => b >= a);
  return {
    kind: stacked ? "stacked" : "horizontal",
    symbolHeight,
    box,
    gaps: {
      left: Math.min(...spans.map(([from]) => box.left - from)),
      // On the page itself the span stops before the counter: the room to its right is at least this.
      right: Math.min(...spans.map(([, to]) => to - box.right)),
      above: first.top - top,
      below: (below ? below.top : bottom + 1) - box.bottom - 1,
    },
  };
}

function measureLogo(image: Pixels, view: PageView): Reading[] {
  const logo = findLockup(image);
  if (typeof logo === "string") return (["NF-LG-03", "NF-LG-04", "NF-LG-11"] as const).map((rule) => ({ rule, result: "unknown", evidence: logo }));
  const { box, symbolHeight } = logo;
  const pixel = reader(image);

  const room = Math.min(...Object.values(logo.gaps));
  const side = (Object.entries(logo.gaps).find(([, gap]) => gap === room) ?? ["around"])[0];
  const where = { left: "left of", right: "right of", above: "above", below: "below" }[side] ?? "around";
  const needed = symbolHeight / 4;
  const space: Reading = {
    rule: "NF-LG-03",
    result: room < needed ? "fail" : "pass",
    evidence: `${room} px of clear space ${where} the logo; ${needed.toFixed(1)} px needed (a quarter of the ${symbolHeight} px symbol).`,
  };

  const cssPerPixel = view.displayWidth / image.width;
  const size = (box.right - box.left + 1) * cssPerPixel;
  const min = MIN_WIDTH[logo.kind];
  // One pixel either way decides nothing when the file is coarser than the display or its edges were drawn here.
  const coarse = cssPerPixel > 1;
  const nearLimit = size < min ? (coarse || view.drawn) && size + cssPerPixel >= min : coarse && size - cssPerPixel < min;
  const width: Reading = {
    rule: "NF-LG-04",
    result: nearLimit ? "unknown" : size >= min ? "pass" : "fail",
    evidence: `The ${logo.kind} logo is ${size.toFixed(1)} CSS px wide at a display width of ${view.displayWidth} px; the minimum is ${min}.`,
  };

  // The name is Ink in the master. The symbol, on its left in the horizontal lockup, is not sampled.
  let [dark, other] = [0, 0];
  let sum: RGB = [0, 0, 0];
  for (let y = box.top; y <= box.bottom; y++) {
    for (let x = box.left + Math.floor((box.right - box.left) * 0.35); x <= box.right; x++) {
      const c = pixel(x, y);
      if (luminance(c) >= 0.25) continue;
      dark++;
      if (distance(c, INK) <= 35) continue;
      other++;
      sum = [sum[0] + c[0], sum[1] + c[1], sum[2] + c[2]];
    }
  }
  const colour: Reading = { rule: "NF-LG-11", result: "pass", evidence: "The name in the logo is Ink, as in the master." };
  if (dark <= 30) Object.assign(colour, { result: "unknown", evidence: "The name in the logo is not dark enough to read its colour." });
  else if (other / dark > 0.85) Object.assign(colour, { result: "fail", evidence: `The name in the logo is ${hex(mix([0, 0, 0], sum, 1 / other))}; the master is Ink ${hex(INK)}.` });
  return [space, width, colour];
}

// ------------------------------------------------------------------ Panels (NF-VI-01, NF-VI-03)

interface Panel { colour: RGB; share: number }

/** Large areas of one solid colour. Photos and gradients change from pixel to pixel, so they do not count. */
export function solidPanels(image: Pixels): Panel[] {
  const { width: w, height: h } = image;
  const pixel = reader(image);
  const counts = new Map<number, number>();
  let total = 0;
  for (let y = 0; y + 2 < h; y += 2) {
    for (let x = 0; x + 2 < w; x += 2) {
      total++;
      const c = pixel(x, y);
      if (distance(c, pixel(x + 2, y)) > 2 || distance(c, pixel(x, y + 2)) > 2) continue;
      const key = (c[0] << 16) | (c[1] << 8) | c[2];
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  const colours = [...counts].map(([key, n]) => ({ c: [key >> 16, (key >> 8) & 255, key & 255] as RGB, n })).sort((a, b) => b.n - a.n);
  const panels: Panel[] = [];
  const used = new Set<number>();
  for (const [i, { c, n }] of colours.entries()) {
    if (n / total < 0.005) break;
    if (used.has(i)) continue;
    let [core, around] = [0, 0];
    for (const [k, other] of colours.entries()) {
      const d = distance(c, other.c);
      if (d > 8) continue;
      used.add(k);
      around += other.n;
      if (d <= 2) core += other.n;
    }
    if (around / total >= MIN_PANEL_SHARE && core / around >= 0.8) panels.push({ colour: c, share: around / total });
  }
  return panels;
}

function measurePalette(panels: readonly Panel[]): Reading {
  const rule = "NF-VI-01";
  if (!panels.length) return { rule, result: "unknown", evidence: "No solid panel was found to compare with the palette." };
  // A tint of a palette colour towards Paper or Ink belongs to the system (NF-VI-02); whether it suits is the model's question.
  const off = panels.map((p) => ({ ...p, d: Math.min(...PALETTE.flatMap((c) => [distanceToBlend(p.colour, c, PAPER), distanceToBlend(p.colour, c, INK)])) }));
  const worst = off.sort((a, b) => b.d - a.d)[0]!;
  const about = `A panel over ${Math.round(worst.share * 100)}% of the page is ${hex(worst.colour)}`;
  if (worst.d > 40) return { rule, result: "fail", evidence: `${about}, outside the Nera palette.` };
  if (worst.d > 12) return { rule, result: "unknown", evidence: `${about}, close to the Nera palette but not in it.` };
  return { rule, result: "pass", evidence: `Solid panels are in the Nera palette: ${panels.map((p) => hex(p.colour)).join(", ")}.` };
}

/** Colours of the lettering on a panel, with the height of its letters. */
function lettering(image: Pixels, panel: Panel, displayWidth: number) {
  const { width: w, height: h } = image;
  const pixel = reader(image);
  const scale = displayWidth / w;
  const ground = (x: number, y: number) => distance(pixel(x, y), panel.colour) <= 16;
  const letters: { colour: RGB; ratio: number; height: number }[] = [];
  for (const { box, pixels } of areas({ left: 0, right: w - 1, top: 0, bottom: h - 1 }, (x, y) => !ground(x, y))) {
    const [bw, bh] = [box.right - box.left + 1, box.bottom - box.top + 1];
    if (bh < 6 || bh * scale > 80 || bw > bh * 4 || pixels.length < 8) continue;
    if (box.left < 1 || box.top < 1 || box.right > w - 2 || box.bottom > h - 2) continue;
    // A letter stands on the panel: the frame around it is the panel's colour.
    let [frame, clear] = [0, 0];
    for (let x = box.left - 1; x <= box.right + 1; x++) for (const y of [box.top - 1, box.bottom + 1]) { frame++; if (ground(x, y)) clear++; }
    for (let y = box.top; y <= box.bottom; y++) for (const x of [box.left - 1, box.right + 1]) { frame++; if (ground(x, y)) clear++; }
    if (clear / frame < 0.9) continue;
    const shades = pixels.map((p) => pixel(p % 65536, Math.floor(p / 65536)));
    const colour = shades.reduce((far, c) => (distance(c, panel.colour) > distance(far, panel.colour) ? c : far));
    if (distance(colour, panel.colour) < MIN_TEXT_DISTANCE) continue;
    // A letter has one colour, softened at its edges. Pieces of a photo and the logo's gradient have several.
    if (shades.filter((c) => distanceToBlend(c, panel.colour, colour) > 24).length > shades.length * 0.15) continue;
    letters.push({ colour, ratio: contrast(colour, panel.colour), height: bh * scale });
  }
  // Thin strokes are paler than their colour: a shade between the panel and a stronger colour is that colour.
  const groups: { colour: RGB; ratio: number; heights: number[] }[] = [];
  for (const l of letters.sort((a, b) => distance(b.colour, panel.colour) - distance(a.colour, panel.colour))) {
    const group = groups.find((g) => distanceToBlend(l.colour, g.colour, panel.colour) <= 16);
    if (group) group.heights.push(l.height);
    else groups.push({ colour: l.colour, ratio: l.ratio, heights: [l.height] });
  }
  return groups.filter((g) => g.heights.length >= MIN_GLYPHS);
}

function measureContrast(image: Pixels, panels: readonly Panel[], displayWidth: number): Reading {
  const rule = "NF-VI-03";
  const found = panels.flatMap((panel) => lettering(image, panel, displayWidth).map((g) => ({
    ...g, ground: panel.colour, height: g.heights.sort((a, b) => a - b)[Math.floor(g.heights.length * 0.75)]!,
  })));
  const worst = found.sort((a, b) => a.ratio - b.ratio || b.heights.length - a.heights.length)[0];
  if (!worst) return { rule, result: "unknown", evidence: "No lettering was found on a solid panel." };
  const about = `${hex(worst.colour)} text on ${hex(worst.ground)} has a contrast of ${worst.ratio.toFixed(2)}:1`;
  if (worst.ratio < LARGE_TEXT_RATIO) return { rule, result: "fail", evidence: `${about}; even large text needs ${LARGE_TEXT_RATIO}:1.` };
  const small = found.find((f) => f.ratio < TEXT_RATIO && f.height < LARGE_CAP_HEIGHT);
  if (small) return { rule, result: "unknown", evidence: `${about}; that is enough for large text only.` };
  return { rule, result: "pass", evidence: `The weakest text on a solid panel: ${about}.` };
}

// ------------------------------------------------------------------ Page

/** One reading for each measured rule, in rule order. */
export function measurePage(image: Pixels, view: PageView): Reading[] {
  const panels = solidPanels(image);
  return [...measureLogo(image, view), measurePalette(panels), measureContrast(image, panels, view.displayWidth)];
}
