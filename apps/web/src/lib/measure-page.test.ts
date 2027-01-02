import { describe, expect, it, vi } from "vitest";
import { contrast, measurePage, solidPanels } from "./measure-page";

type C = [number, number, number];
const INK: C = [16, 35, 57], PAPER: C = [255, 255, 255], LIME: C = [169, 231, 74], MIST: C = [233, 245, 240], GREEN: C = [0, 168, 107], PURPLE: C = [98, 46, 147];

function page(width: number, height: number, ground: C = PAPER) {
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  const image = { width, height, data };
  const rect = (x: number, y: number, w: number, h: number, c: C) => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) data.set(c, 4 * (j * width + i));
  };
  /** A photo: no two neighbours alike, and dark enough to count as artwork. */
  const photo = (x: number, y: number, w: number, h: number) => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) data.set([(i * 37 + j * 11) % 160, (i * 13 + j * 53) % 150, (i * 7 + j * 29) % 140], 4 * (j * width + i));
  };
  /** Ten separate letters. */
  const text = (x: number, y: number, size: number, c: C) => {
    for (let n = 0; n < 10; n++) { rect(x + n * size, y, Math.ceil(size / 4), size, c); rect(x + n * size, y + size - Math.ceil(size / 4), Math.ceil(size / 2), Math.ceil(size / 4), c); }
  };
  /** The horizontal lockup, `w` wide and w/5 high: a green symbol, then the name. */
  const logo = (x: number, y: number, w: number, name: C = INK) => {
    const h = Math.round(w / 5);
    rect(x, y, h, h, GREEN);
    rect(x + h + Math.round(h / 4), y + Math.round(h / 4), w - h - Math.round(h / 4), Math.round(h / 2), name);
  };
  rect(0, 0, width, height, ground);
  return { image, rect, photo, text, logo };
}

const SOCIAL = { displayWidth: 360, drawn: false };
/** A 1080 px feed post as on the Nera template; each test breaks one thing. */
function post(over: { logoWidth?: number; logoName?: C; labelGap?: number; panel?: C; panelText?: C } = {}) {
  const p = page(1080, 1080);
  p.logo(70, 70, over.logoWidth ?? 540, over.logoName);
  p.text(70, 70 + Math.round((over.logoWidth ?? 540) / 5) + (over.labelGap ?? 60), 30, [0, 108, 91]);
  p.photo(0, 500, 1080, 250);
  p.rect(0, 750, 1080, 330, over.panel ?? INK);
  p.text(70, 830, 45, over.panelText ?? PAPER);
  return p.image;
}
const results = (image: Parameters<typeof measurePage>[0], view = SOCIAL) => Object.fromEntries(measurePage(image, view).map((r) => [r.rule, r.result]));
const evidence = (image: Parameters<typeof measurePage>[0], rule: string) => measurePage(image, SOCIAL).find((r) => r.rule === rule)!.evidence;
const ALL_PASS = { "NF-LG-03": "pass", "NF-LG-04": "pass", "NF-LG-11": "pass", "NF-VI-01": "pass", "NF-VI-03": "pass" };

// Whole pages are drawn and measured here: up to 3 s alone, more when every package is tested at once.
vi.setConfig({ testTimeout: 20_000 });

describe("FR-SCORE-05 measuring a page (ADR-071)", () => {
  it("AC-SCORE-05.5 passes a page that keeps every measured rule", () => {
    expect(results(post())).toEqual(ALL_PASS);
  });

  it("AC-SCORE-05.5 NF-LG-04: 160 CSS px passes and 159 fails, in display pixels", () => {
    expect(results(post({ logoWidth: 480 }))).toMatchObject({ "NF-LG-04": "pass" });
    expect(results(post({ logoWidth: 477 }))).toEqual({ ...ALL_PASS, "NF-LG-04": "fail" });
    expect(evidence(post({ logoWidth: 477 }), "NF-LG-04")).toContain("159.0 CSS px");
  });

  it("AC-SCORE-05.6 NF-LG-04: one pixel short decides nothing when the file is coarser than the display or was drawn here", () => {
    expect(results(post({ logoWidth: 479 }), { displayWidth: 360, drawn: true })).toMatchObject({ "NF-LG-04": "unknown" });
    expect(results(post({ logoWidth: 72 }), { displayWidth: 2400, drawn: false })).toMatchObject({ "NF-LG-04": "unknown" });
  });

  it("AC-SCORE-05.5 NF-LG-03: a label nearer than a quarter of the symbol fails", () => {
    expect(results(post({ labelGap: 27 }))).toMatchObject({ "NF-LG-03": "pass" });
    expect(results(post({ labelGap: 26 }))).toEqual({ ...ALL_PASS, "NF-LG-03": "fail" });
  });

  it("AC-SCORE-05.5 NF-LG-11: a recoloured name fails and the evidence gives its colour", () => {
    expect(results(post({ logoName: PURPLE }))).toEqual({ ...ALL_PASS, "NF-LG-11": "fail" });
    expect(evidence(post({ logoName: PURPLE }), "NF-LG-11")).toContain("#622E93");
  });

  it("AC-SCORE-05.5 NF-VI-01: a panel outside the palette fails; palette colours and their tints pass", () => {
    expect(results(post({ panel: PURPLE }))).toEqual({ ...ALL_PASS, "NF-VI-01": "fail" });
    for (const panel of [MIST, [29, 56, 77], [0, 108, 91]] as C[]) expect(results(post({ panel, panelText: panel === MIST ? INK : PAPER }))).toEqual(ALL_PASS);
    expect(results(post({ panel: [30, 90, 60] }))).toMatchObject({ "NF-VI-01": "unknown" });
  });

  it("AC-SCORE-05.5 NF-VI-03: white on Lime fails (NF-VI-03 gives 1.48:1)", () => {
    expect(contrast(PAPER, LIME)).toBeCloseTo(1.48, 2);
    expect(contrast(INK, PAPER)).toBeCloseTo(15.89, 1);
    expect(results(post({ panel: LIME }))).toEqual({ ...ALL_PASS, "NF-VI-03": "fail" });
  });

  it("AC-SCORE-05.6 NF-VI-03: a ratio between 3:1 and 4.5:1 is left to the Checker for small text and passes for large text", () => {
    const grey: C = [130, 130, 130];
    const at = (size: number) => { const p = page(1080, 1080); p.logo(70, 70, 540); p.text(70, 500, size, grey); return p.image; };
    expect(results(at(30))).toMatchObject({ "NF-VI-03": "unknown" });
    expect(results(at(90))).toMatchObject({ "NF-VI-03": "pass" });
  });

  it("finds the logo on a light plate over a photo, and measures its room to the plate's edge", () => {
    const at = (margin: number) => {
      const p = page(1080, 1080, INK);
      p.photo(0, 0, 1080, 400);
      p.rect(40, 40, 540 + 2 * margin, 108 + 2 * margin, MIST);
      p.logo(40 + margin, 40 + margin, 540);
      p.text(70, 600, 45, PAPER);
      return p.image;
    };
    expect(results(at(40))).toEqual(ALL_PASS);
    expect(results(at(20))).toEqual({ ...ALL_PASS, "NF-LG-03": "fail" });
  });

  it("AC-SCORE-05.6 what it cannot locate is unknown, never a pass", () => {
    expect(new Set(Object.values(results(page(400, 400).image)))).toEqual(new Set(["unknown", "pass"])); // only the white panel is readable
    const photo = page(600, 600);
    photo.photo(0, 0, 600, 600);
    expect(new Set(Object.values(results(photo.image)))).toEqual(new Set(["unknown"]));
    const stretched = page(1080, 1080);
    stretched.rect(70, 70, 800, 75, INK);
    expect(results(stretched.image)).toMatchObject({ "NF-LG-03": "unknown", "NF-LG-04": "unknown", "NF-LG-11": "unknown" });
  });

  it("does not take a photo for a panel", () => {
    const p = page(600, 600);
    p.photo(0, 0, 600, 400);
    expect(solidPanels(p.image).map((x) => x.colour)).toEqual([PAPER]);
  });
});
