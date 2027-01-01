// Owner: Leader (Ownership.md). Artwork on a matte frame: PNG/JPG as an image, PDF with lazy pdf.js
// (isEvalSupported: false), evidence boxes over the artwork and a paired text list of every region
// (UX-UI.md §6.2.5, NFR-A11Y-02, FR-REVIEW-10). Zoom 50 %–300 %.
import type { NormalizedRegion } from "@bcai/contracts";
import { ChevronLeft, ChevronRight, MapPin, Minus, Plus, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type UIEvent } from "react";
import { openPdf } from "../lib/pdf";
import { Button, cx } from "./ui";

export interface FindingHighlight {
  findingId: string;
  page: number;
  region: NormalizedRegion;
  label: string;
  tone: "fail" | "review" | "info" | "esc";
}

export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 3;
export const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z * 100) / 100));

const isWholePage = (r: NormalizedRegion) => r.width >= 1 && r.height >= 1;

const BOX: Record<FindingHighlight["tone"], string> = {
  fail: "border-fail-border bg-fail-border/10",
  review: "border-review-border bg-review-border/10",
  info: "border-info-border bg-info-border/10",
  esc: "border-esc-border bg-esc-border/10",
};

export interface ArtworkViewerProps {
  fileUrl: string | null;
  mime: "image/png" | "image/jpeg" | "application/pdf";
  pageCount: number;
  currentPage: number;
  zoom: number;
  highlights: FindingHighlight[];
  selectedFindingId: string | null;
  onPageChange: (page: number) => void;
  onZoomChange: (zoom: number) => void;
  onSelectFinding?: (findingId: string) => void;
  /** CSS height of the frame. */
  height?: string;
  showRegionList?: boolean;
  label?: string;
  /** Synchronised pan (comparison view, ADR-049): fractions of the scrollable range. */
  scroll?: { x: number; y: number } | null;
  onScroll?: (pos: { x: number; y: number }) => void;
  /** The link to the file could not be read, so `fileUrl` will stay empty until `onReload`. */
  linkFailed?: boolean;
  /** Asks for a fresh link to the file. Without it, "Load again" reads the same address again. */
  onReload?: () => unknown;
  /** Extra layer drawn over the page (comparison overlay). */
  overlay?: { url: string; mime: ArtworkViewerProps["mime"]; opacity: number } | null;
}

/** After this long without a picture, the frame says so and offers to load it again. Loading goes on meanwhile. */
const SLOW_AFTER_MS = 12_000;

/** Draws one page. `onDrawn` fires once the page is on screen (PDF rendered or image loaded), `onFail` when it cannot be. */
function PageImage({
  url,
  mime,
  page,
  width,
  onSize,
  onDrawn,
  onFail,
  visible = true,
}: {
  url: string;
  mime: ArtworkViewerProps["mime"];
  page: number;
  width: number;
  onSize?: (h: number) => void;
  onDrawn?: () => void;
  onFail?: () => void;
  visible?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState<string | null>(null);
  // A ref, so a new callback does not restart the rendering effect.
  const drawn = useRef(onDrawn);
  drawn.current = onDrawn;
  const failed = useRef(onFail);
  failed.current = onFail;

  useEffect(() => {
    if (mime !== "application/pdf" || width <= 0) return;
    let cancelled = false;
    let task: { cancel: () => void; promise: Promise<unknown> } | null = null;
    setError(null);
    openPdf(url)
      .then(async (doc) => {
        const p = await doc.getPage(Math.min(page, doc.numPages));
        if (cancelled || !canvasRef.current) return;
        const base = p.getViewport({ scale: 1 });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = p.getViewport({ scale: (width / base.width) * dpr });
        const canvas = canvasRef.current;
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${viewport.width / dpr}px`;
        canvas.style.height = `${viewport.height / dpr}px`;
        onSize?.(viewport.height / dpr);
        task = p.render({ canvas, viewport });
        await task.promise;
        if (!cancelled) drawn.current?.();
      })
      .catch((e: unknown) => {
        if (!cancelled && (e as { name?: string })?.name !== "RenderingCancelledException") {
          setError("The file could not be displayed.");
          failed.current?.();
        }
      });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [url, mime, page, width, onSize]);

  if (error) return <div className="flex h-64 items-center justify-center bg-surface text-sm text-fail-text">{error}</div>;
  // Until it is drawn, a canvas is an empty 300 × 150 box: keep it out of the layout so no white box shows.
  if (mime === "application/pdf") return <canvas ref={canvasRef} className={cx("block bg-white", !visible && "hidden")} aria-hidden />;
  return (
    <img
      src={url}
      alt=""
      draggable={false}
      className={cx("block bg-white select-none", !visible && "hidden")}
      style={{ width }}
      onLoad={(e) => {
        onSize?.(e.currentTarget.height);
        drawn.current?.();
      }}
      onError={() => {
        setError("The file could not be displayed.");
        failed.current?.();
      }}
    />
  );
}

function SlowNote({ children }: { children: ReactNode }) {
  return (
    <div className="relative flex flex-col items-center gap-2 text-ink-2">
      <p>This is taking longer than usual.</p>
      {children}
    </div>
  );
}

export function ArtworkViewer({
  fileUrl,
  mime,
  pageCount,
  currentPage,
  zoom,
  highlights,
  selectedFindingId,
  onPageChange,
  onZoomChange,
  onSelectFinding,
  height = "min(70vh, 760px)",
  showRegionList = true,
  label = "Artwork",
  scroll,
  onScroll,
  linkFailed = false,
  onReload,
  overlay,
}: ArtworkViewerProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [frameWidth, setFrameWidth] = useState(0);
  const syncing = useRef(false);

  useLayoutEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setFrameWidth(el.clientWidth));
    ro.observe(el);
    setFrameWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const width = Math.max(0, (frameWidth - 32) * zoom);
  // The page is "drawn" once per file and page; a zoom change re-renders in place without the placeholder.
  const [attempt, setAttempt] = useState(0);
  const drawKey = `${fileUrl ?? "no link"}#${currentPage}#${attempt}`;
  const [drawnKey, setDrawnKey] = useState<string | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [slowKey, setSlowKey] = useState<string | null>(null);
  const [reloading, setReloading] = useState(false);
  const drawn = fileUrl !== null && drawnKey === drawKey;
  const failed = !reloading && (fileUrl ? failedKey === drawKey : linkFailed);
  const slow = !reloading && slowKey === drawKey;
  const markDrawn = useCallback(() => setDrawnKey(drawKey), [drawKey]);
  const markFailed = useCallback(() => setFailedKey(drawKey), [drawKey]);

  useEffect(() => {
    if (drawn || failed || reloading) return;
    const timer = setTimeout(() => setSlowKey(drawKey), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [drawn, failed, reloading, drawKey]);

  // Links live for 5 minutes (FR-ASSET-06), so a reload asks for a new one; the same address is read again only
  // when there is no newer one.
  const latestUrl = useRef(fileUrl);
  latestUrl.current = fileUrl;
  const reload = async () => {
    const before = fileUrl;
    setReloading(true);
    try {
      await onReload?.();
    } finally {
      setReloading(false);
      if (latestUrl.current === before) setAttempt((n) => n + 1);
    }
  };
  const reloadButton = (
    <Button size="sm" onClick={() => void reload()}>
      Load again
    </Button>
  );
  // Evidence boxes are placed in % of the page, so they wait for the page (bug report item 3).
  const pageHighlights = drawn ? highlights.filter((h) => h.page === currentPage) : [];

  // Bring the selected evidence box into view (FR-REVIEW-10).
  useEffect(() => {
    if (!selectedFindingId) return;
    const box = frameRef.current?.querySelector<HTMLElement>(`[data-finding="${selectedFindingId}"]`);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    box?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center", inline: "center" });
  }, [selectedFindingId, currentPage, width, drawn]);

  // Follow the other pane when panning is locked (ADR-049).
  useEffect(() => {
    const el = frameRef.current;
    if (!el || !scroll) return;
    syncing.current = true;
    el.scrollLeft = scroll.x * (el.scrollWidth - el.clientWidth);
    el.scrollTop = scroll.y * (el.scrollHeight - el.clientHeight);
    requestAnimationFrame(() => (syncing.current = false));
  }, [scroll]);

  const handleScroll = (e: UIEvent<HTMLDivElement>) => {
    if (!onScroll || syncing.current) return;
    const el = e.currentTarget;
    onScroll({
      x: el.scrollWidth > el.clientWidth ? el.scrollLeft / (el.scrollWidth - el.clientWidth) : 0,
      y: el.scrollHeight > el.clientHeight ? el.scrollTop / (el.scrollHeight - el.clientHeight) : 0,
    });
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label={`${label} controls`}>
        <div className="inline-flex items-center rounded-md border border-line bg-surface">
          <button type="button" className="p-1.5 text-ink-2 hover:bg-subtle disabled:opacity-40" aria-label="Previous page" disabled={currentPage <= 1} onClick={() => onPageChange(currentPage - 1)}>
            <ChevronLeft className="size-4" aria-hidden />
          </button>
          <span className="px-2 text-xs tabular text-ink-2" aria-live="polite">
            Page {currentPage} / {pageCount}
          </span>
          <button type="button" className="p-1.5 text-ink-2 hover:bg-subtle disabled:opacity-40" aria-label="Next page" disabled={currentPage >= pageCount} onClick={() => onPageChange(currentPage + 1)}>
            <ChevronRight className="size-4" aria-hidden />
          </button>
        </div>
        <div className="inline-flex items-center rounded-md border border-line bg-surface">
          <button type="button" className="p-1.5 text-ink-2 hover:bg-subtle disabled:opacity-40" aria-label="Zoom out" disabled={zoom <= ZOOM_MIN} onClick={() => onZoomChange(clampZoom(zoom - 0.25))}>
            <Minus className="size-4" aria-hidden />
          </button>
          <span className="w-12 text-center text-xs tabular text-ink-2">{Math.round(zoom * 100)}%</span>
          <button type="button" className="p-1.5 text-ink-2 hover:bg-subtle disabled:opacity-40" aria-label="Zoom in" disabled={zoom >= ZOOM_MAX} onClick={() => onZoomChange(clampZoom(zoom + 0.25))}>
            <Plus className="size-4" aria-hidden />
          </button>
          <button type="button" className="border-l border-line p-1.5 text-ink-2 hover:bg-subtle" aria-label="Reset zoom" onClick={() => onZoomChange(1)}>
            <RotateCcw className="size-4" aria-hidden />
          </button>
        </div>
      </div>

      <div
        ref={frameRef}
        onScroll={handleScroll}
        className="relative overflow-auto rounded-lg border border-line bg-matte p-4"
        style={{ height } as CSSProperties}
        role="region"
        aria-label={`${label}, page ${currentPage} of ${pageCount}`}
        tabIndex={0}
      >
        {failed ? (
          <div className="flex h-64 flex-col items-center justify-center gap-3 rounded-md bg-surface text-sm text-fail-text" role="alert">
            <p>The artwork could not be loaded.</p>
            {reloadButton}
          </div>
        ) : !fileUrl ? (
          <div className={cx("flex h-full flex-col items-center justify-center gap-3 rounded-md bg-subtle text-sm text-muted", !slow && "animate-shimmer")} aria-busy="true">
            {slow && <SlowNote>{reloadButton}</SlowNote>}
          </div>
        ) : (
          <div className={cx("relative mx-auto", drawn && "shadow-md")} style={{ width }}>
            {!drawn && (
              <div className="relative flex h-64 flex-col items-center justify-center gap-3 overflow-hidden rounded-md bg-subtle text-sm text-muted" role="status" aria-live="polite">
                {/* Only the background shimmers; fading the text itself would drop it below WCAG AA contrast. */}
                <span className="absolute inset-0 animate-shimmer bg-matte" aria-hidden />
                <span className="relative">Loading artwork…</span>
                {slow && <SlowNote>{reloadButton}</SlowNote>}
              </div>
            )}
            <PageImage key={attempt} url={fileUrl} mime={mime} page={currentPage} width={width} onDrawn={markDrawn} onFail={markFailed} visible={drawn} />
            {overlay && (
              <div className="pointer-events-none absolute inset-0" style={{ opacity: overlay.opacity }}>
                <PageImage url={overlay.url} mime={overlay.mime} page={currentPage} width={width} />
              </div>
            )}
            {pageHighlights.map((h) => {
              const selected = h.findingId === selectedFindingId;
              return (
                <button
                  key={h.findingId}
                  type="button"
                  data-finding={h.findingId}
                  aria-label={`Evidence: ${h.label}`}
                  aria-pressed={selected}
                  onClick={() => onSelectFinding?.(h.findingId)}
                  className={cx("absolute rounded-sm border-2", BOX[h.tone], isWholePage(h.region) && "pointer-events-none", selected && "animate-highlight border-[3px] border-info-border ring-4 ring-info-border/25")}
                  style={{
                    left: `${h.region.x * 100}%`,
                    top: `${h.region.y * 100}%`,
                    width: `${h.region.width * 100}%`,
                    height: `${h.region.height * 100}%`,
                    // A tint over the whole page would change the colours the Checker has to judge.
                    ...(isWholePage(h.region) ? { background: "none" } : {}),
                  }}
                />
              );
            })}
          </div>
        )}
      </div>

      {showRegionList && highlights.length > 0 && (
        <div>
          <p className="text-xs font-semibold tracking-wide text-faint uppercase">Evidence regions (text list)</p>
          <ul className="mt-1 flex flex-col gap-1">
            {highlights.map((h) => (
              <li key={h.findingId}>
                <button
                  type="button"
                  onClick={() => {
                    if (h.page !== currentPage) onPageChange(h.page);
                    onSelectFinding?.(h.findingId);
                  }}
                  className={cx("flex w-full items-start gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-subtle", h.findingId === selectedFindingId && "bg-info-bg")}
                >
                  <MapPin className="mt-0.5 size-3.5 shrink-0 text-muted" aria-hidden />
                  <span>
                    {h.label} · page {h.page} ·{" "}
                    <span className="tabular text-muted">
                      {isWholePage(h.region)
                        ? "whole page"
                        : `x ${Math.round(h.region.x * 100)}%, y ${Math.round(h.region.y * 100)}%, ${Math.round(h.region.width * 100)}×${Math.round(h.region.height * 100)}%`}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
