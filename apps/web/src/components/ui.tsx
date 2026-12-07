// Owner: Leader (Ownership.md). Basic building blocks in the UX-UI.md §6.2 style: buttons, fields, cards,
// page header, skeletons and empty states. Components take typed props only (§6.2.5).
import { LoaderCircle } from "lucide-react";
import { forwardRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { Link, type LinkProps } from "react-router";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

type Variant = "primary" | "secondary" | "ghost" | "destructive";
type Size = "sm" | "md";

const VARIANT: Record<Variant, string> = {
  primary: "bg-brand text-surface hover:bg-brand-hover border border-brand hover:border-brand-hover",
  secondary: "bg-surface text-ink border border-[#cdc8b9] hover:border-ink hover:bg-canvas",
  ghost: "bg-transparent text-ink-2 border border-transparent hover:bg-subtle hover:text-ink",
  destructive: "bg-fail-border text-surface border border-fail-border hover:bg-fail-text hover:border-fail-text",
};
const SIZE: Record<Size, string> = { sm: "h-8 px-3.5 text-sm gap-1.5", md: "h-10 px-5 text-body gap-2" };

export const buttonClass = (variant: Variant = "secondary", size: Size = "md") =>
  cx(
    "inline-flex items-center justify-center rounded-md font-medium tracking-[0.005em] whitespace-nowrap no-underline transition-colors duration-[120ms]",
    "disabled:opacity-55 disabled:cursor-not-allowed aria-disabled:opacity-55 aria-disabled:cursor-not-allowed",
    VARIANT[variant],
    SIZE[size],
  );

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", size = "md", loading, icon, className, children, disabled, type = "button", ...rest },
  ref,
) {
  return (
    <button ref={ref} type={type} className={cx(buttonClass(variant, size), className)} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {loading ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
});

export function LinkButton({ variant = "secondary", size = "md", icon, className, children, ...rest }: LinkProps & { variant?: Variant; size?: Size; icon?: ReactNode }) {
  return (
    <Link className={cx(buttonClass(variant, size), className)} {...rest}>
      {icon}
      {children}
    </Link>
  );
}

/** A disabled action that keeps its reason visible (UX-UI.md §6.1 principle 6). */
export function Blocked({ reason, children }: { reason: string | null | undefined; children: ReactNode }) {
  if (!reason) return <>{children}</>;
  return (
    <span className="inline-flex flex-col items-start gap-1">
      {children}
      <span className="text-xs text-muted">{reason}</span>
    </span>
  );
}

export function Card({
  title,
  eyebrow,
  actions,
  children,
  className,
  id,
  padded = true,
}: {
  title?: ReactNode;
  eyebrow?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
  padded?: boolean;
}) {
  return (
    <section id={id} className={cx("card-elevated rounded-lg border border-line bg-surface", className)}>
      {(title || actions || eyebrow) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
          <div className="min-w-0">
            {eyebrow && <p className="eyebrow mb-0.5">{eyebrow}</p>}
            {typeof title === "string" ? <h3 className="text-h3">{title}</h3> : title}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={padded ? "p-5" : undefined}>{children}</div>
    </section>
  );
}

export interface Crumb {
  label: string;
  to?: string;
}

export function PageHeader({
  title,
  subtitle,
  crumbs,
  eyebrow,
  actions,
  meta,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  crumbs?: Crumb[];
  /** Section label above the title when the page has no breadcrumb trail. */
  eyebrow?: ReactNode;
  actions?: ReactNode;
  meta?: ReactNode;
}) {
  return (
    <div className="mb-7 flex flex-col gap-2.5">
      {crumbs && crumbs.length > 0 ? (
        <nav aria-label="Breadcrumb" className="eyebrow">
          <ol className="flex flex-wrap items-center gap-1.5">
            {crumbs.map((c, i) => (
              <li key={i} className="flex items-center gap-1.5">
                {i > 0 && (
                  <span aria-hidden className="text-faint">
                    /
                  </span>
                )}
                {c.to ? (
                  <Link to={c.to} className="text-accent no-underline hover:underline">
                    {c.label}
                  </Link>
                ) : (
                  <span aria-current="page" className="text-muted">
                    {c.label}
                  </span>
                )}
              </li>
            ))}
          </ol>
        </nav>
      ) : (
        eyebrow && <p className="eyebrow">{eyebrow}</p>
      )}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="break-words">{title}</h1>
          {subtitle && <p className="mt-1.5 max-w-3xl text-[15px] leading-6 text-muted">{subtitle}</p>}
          {meta && <div className="mt-3 flex flex-wrap items-center gap-2">{meta}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

export function Field({ label, hint, error, children, htmlFor, required }: { label: string; hint?: ReactNode; error?: string | null; children: ReactNode; htmlFor?: string; required?: boolean }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={htmlFor} className="text-sm font-medium text-ink-2">
        {label}
        {required && <span className="text-fail-text"> *</span>}
      </label>
      {children}
      {hint && !error && <p className="text-xs text-muted">{hint}</p>}
      {error && (
        <p className="text-xs font-medium text-fail-text" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

const control =
  "w-full rounded-md border border-control bg-surface px-3 text-body text-ink placeholder:text-faint transition-colors duration-[120ms] hover:border-ink-2 disabled:bg-subtle disabled:text-muted aria-invalid:border-fail-border";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} className={cx(control, "h-10", className)} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={cx(control, "min-h-20 py-2", className)} {...rest} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...rest }, ref) {
  return (
    <select ref={ref} className={cx(control, "h-10 pr-8", className)} {...rest}>
      {children}
    </select>
  );
});

export function Checkbox({ label, description, className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; description?: ReactNode }) {
  return (
    <label className={cx("flex cursor-pointer items-start gap-2 text-body", rest.disabled && "cursor-not-allowed opacity-70", className)}>
      <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-brand" {...rest} />
      <span>
        {label}
        {description && <span className="block text-xs text-muted">{description}</span>}
      </span>
    </label>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("animate-shimmer rounded-md bg-subtle", className)} aria-hidden />;
}

export function LoadingBlock({ rows = 4, label = "Loading" }: { rows?: number; label?: string }) {
  return (
    <div aria-busy="true" aria-label={label} className="flex flex-col gap-2">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-10" />
      ))}
    </div>
  );
}

export function EmptyState({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-line bg-surface px-6 py-12 text-center">
      {icon && <div className="mb-1 grid size-12 place-items-center rounded-full bg-brand-subtle text-brand">{icon}</div>}
      <p className="text-h3">{title}</p>
      {body && <div className="max-w-md text-muted">{body}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded-sm border border-line bg-subtle px-1.5 py-0.5 font-mono text-xs text-ink-2">{children}</kbd>;
}

export function Mono({ children, className, title }: { children: ReactNode; className?: string; title?: string }) {
  return (
    <span className={cx("font-mono text-xs tabular", className)} title={title}>
      {children}
    </span>
  );
}

/** Label / value pairs for summaries. */
export function Meta({ items, columns = 2 }: { items: { label: string; value: ReactNode }[]; columns?: 1 | 2 | 3 | 4 }) {
  const cols = { 1: "sm:grid-cols-1", 2: "sm:grid-cols-2", 3: "sm:grid-cols-3", 4: "sm:grid-cols-2 lg:grid-cols-4" }[columns];
  return (
    <dl className={cx("grid grid-cols-1 gap-x-6 gap-y-3", cols)}>
      {items.map((i) => (
        <div key={i.label} className="min-w-0">
          <dt className="text-xs font-medium tracking-[0.06em] text-faint uppercase">{i.label}</dt>
          <dd className="mt-0.5 break-words text-ink">{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Notice({ tone = "info", icon, title, children, className, role }: { tone?: "info" | "review" | "fail" | "pass" | "na" | "esc"; icon?: ReactNode; title?: ReactNode; children?: ReactNode; className?: string; role?: string }) {
  const tones = {
    info: "bg-info-bg text-info-text border-info-border",
    review: "bg-review-bg text-review-text border-review-border",
    fail: "bg-fail-bg text-fail-text border-fail-border",
    pass: "bg-pass-bg text-pass-text border-pass-border",
    na: "bg-na-bg text-na-text border-na-border",
    esc: "bg-esc-bg text-esc-text border-esc-border",
  }[tone];
  return (
    <div role={role} className={cx("flex items-start gap-3 rounded-[12px] border px-4 py-3", tones, className)}>
      {icon && <span className="mt-0.5 shrink-0">{icon}</span>}
      <div className="min-w-0 flex-1">
        {title && <p className="font-medium">{title}</p>}
        {children && <div className={cx(title ? "mt-0.5" : undefined, "text-body")}>{children}</div>}
      </div>
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: { value: T; label: ReactNode; count?: number }[]; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-1 border-b border-line">
      {items.map((i) => (
        <button
          key={i.value}
          role="tab"
          type="button"
          aria-selected={value === i.value}
          onClick={() => onChange(i.value)}
          className={cx(
            "-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-2 text-body font-medium",
            value === i.value ? "border-brand text-ink" : "border-transparent text-muted hover:text-ink",
          )}
        >
          {i.label}
          {i.count !== undefined && <span className="rounded-full bg-subtle px-1.5 text-xs tabular text-ink-2">{i.count}</span>}
        </button>
      ))}
    </div>
  );
}
