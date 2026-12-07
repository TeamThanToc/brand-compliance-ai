// Owner: Leader (Ownership.md). Serves the fictional sample files (repository `File checks/` and the
// sample guideline PDFs) at /samples/<key>.pdf for the prototype's artwork viewer (ADR-022: fictional
// or public material only). In `vite dev` they are streamed from the repository; `vite build` copies them.
import fs from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

const repo = path.resolve(import.meta.dirname, "../..");

/** Sample key → file in the repository. The keys are what the mock data layer links to. */
export const SAMPLE_FILES: Record<string, string> = {
  "standee-pass": "File checks/standee checks/(Standee) banners.pdf",
  "standee-fail": "File checks/standee checks/FAIL 3 checks/(Standee) banners.pdf",
  "brochure-pass": "File checks/brochure checks/brochures.pdf",
  "brochure-fail": "File checks/brochure checks/brochures - FAIL 3 checks.pdf",
  "carousel-pass": "File checks/carousel checks/(Carousel) social posts - Nera Finance.pdf",
  "carousel-fail": "File checks/carousel checks/(Carousel) social posts - FAIL 3 checks.pdf",
  "artwork-pass": "File checks/artwork checks/Campaign artwork.pdf",
  "artwork-fail": "File checks/artwork checks/Campaign artwork - FAIL 3 checks.pdf",
  "guideline-nf-bg": "Sample_Brand_Nera_Finance_Guidlines_and_Compliance.pdf",
  "guideline-fsg03": "Guidelines on Standards of Conduct for Digital Advertising Activities.pdf",
};

export function samplesPlugin(): Plugin {
  return {
    name: "bcai-samples",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = /^\/samples\/([a-z0-9-]+)\.pdf(?:\?.*)?$/.exec(req.url ?? "");
        const rel = m ? SAMPLE_FILES[m[1]!] : undefined;
        if (!rel) return next();
        const file = path.join(repo, rel);
        if (!fs.existsSync(file)) {
          res.statusCode = 404;
          return res.end();
        }
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Cache-Control", "no-cache");
        fs.createReadStream(file).pipe(res);
      });
    },
    generateBundle() {
      for (const [key, rel] of Object.entries(SAMPLE_FILES)) {
        const file = path.join(repo, rel);
        if (fs.existsSync(file)) this.emitFile({ type: "asset", fileName: `samples/${key}.pdf`, source: fs.readFileSync(file) });
      }
    },
  };
}
