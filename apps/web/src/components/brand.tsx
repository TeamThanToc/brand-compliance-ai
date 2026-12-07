// Owner: Leader (Ownership.md). The product's own mark and wordmark (ADR-061); no third-party logo is used.
import { cx } from "./ui";

/** The product mark: an approval seal drawn for this app (no third-party logo, ADR-061). */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden focusable="false">
      <path d="M16 2.5 27.5 9v14L16 29.5 4.5 23V9Z" fill="currentColor" />
      <path d="m10.5 16.4 3.6 3.6 7.6-8" fill="none" stroke="var(--color-hero-accent)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Wordmark({ tone = "ink" }: { tone?: "ink" | "light" }) {
  return (
    <span className={cx("flex items-center gap-2.5", tone === "light" ? "text-hero-text" : "text-ink")}>
      <BrandMark className={cx("size-7", tone === "light" ? "text-hero-text" : "text-brand")} />
      <span className="text-[17px] leading-none font-medium tracking-[-0.015em]">
        Brand Compliance<span className={tone === "light" ? "text-hero-accent" : "text-accent"}> AI</span>
      </span>
    </span>
  );
}
