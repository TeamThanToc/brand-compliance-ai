// Owner: Leader (Ownership.md). Errors, notices, toasts and dialogs (UX-UI.md §6.2.5: ErrorBanner,
// DataNoticeBanner, ConfirmDialog; toasts in a polite live region).
import type { ApiError } from "@bcai/contracts";
import { CircleCheck, Copy, Info, OctagonExclamationPoint, RefreshCw, X } from "lucide-react";
import { AlertDialog, Dialog } from "radix-ui";
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { toApiError } from "../data/errors";
import { Button, cx } from "./ui";

// ------------------------------------------------------------------ ErrorBanner

export function ErrorBanner({ error, onDismiss, onReload, className }: { error: unknown; onDismiss?: () => void; onReload?: () => void; className?: string }) {
  if (!error) return null;
  const e: ApiError = toApiError(error);
  return (
    <div role="alert" className={cx("flex items-start gap-3 rounded-[12px] border border-fail-border bg-fail-bg px-4 py-3 text-fail-text", className)}>
      <OctagonExclamationPoint className="mt-0.5 size-5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{e.message}</p>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-xs">
          <span>
            Code <span className="font-mono">{e.code}</span>
          </span>
          <span>·</span>
          <span>
            Request ID <span className="font-mono select-all">{e.requestId}</span>
          </span>
          <button type="button" className="inline-flex items-center gap-1 underline" onClick={() => void navigator.clipboard?.writeText(e.requestId)}>
            <Copy className="size-3" aria-hidden /> Copy
          </button>
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {(onReload || e.code === "STALE_VERSION") && onReload && (
          <Button size="sm" variant="secondary" icon={<RefreshCw className="size-4" aria-hidden />} onClick={onReload}>
            Reload
          </Button>
        )}
        {onDismiss && (
          <button type="button" aria-label="Dismiss error" className="rounded-sm p-1 hover:bg-white/50" onClick={onDismiss}>
            <X className="size-4" aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
}

/** Non-dismissible notice shown before a file can be chosen (FR-ASSET-01, ADR-022). */
export function DataNoticeBanner({ noticeText }: { noticeText: string }) {
  return (
    <div role="note" className="flex items-start gap-3 rounded-[12px] border border-info-border bg-info-bg px-4 py-3 text-info-text">
      <Info className="mt-0.5 size-5 shrink-0" aria-hidden />
      <p className="font-medium">{noticeText}</p>
    </div>
  );
}

// ------------------------------------------------------------------ Toasts

interface ToastItem {
  id: number;
  text: string;
  tone: "success" | "info" | "error";
}

const ToastContext = createContext<(text: string, tone?: ToastItem["tone"]) => void>(() => undefined);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const push = useCallback((text: string, tone: ToastItem["tone"] = "success") => {
    const id = ++seq.current;
    setItems((x) => [...x.slice(-3), { id, text, tone }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), 4500);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div role="status" aria-live="polite" className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-[min(92vw,380px)] flex-col gap-2 no-print">
        {items.map((t) => (
          <div key={t.id} className="pointer-events-auto flex animate-rise-in items-start gap-2 rounded-[12px] bg-toast px-4 py-3 text-sm text-hero-text shadow-md">
            {t.tone === "error" ? (
              <OctagonExclamationPoint className="mt-0.5 size-4 shrink-0 text-[#f5a99b]" aria-hidden />
            ) : t.tone === "info" ? (
              <Info className="mt-0.5 size-4 shrink-0 text-hero-accent" aria-hidden />
            ) : (
              <CircleCheck className="mt-0.5 size-4 shrink-0 text-[#9fd9b3]" aria-hidden />
            )}
            <span className="flex-1">{t.text}</span>
            <button type="button" aria-label="Dismiss" onClick={() => setItems((x) => x.filter((i) => i.id !== t.id))}>
              <X className="size-4" aria-hidden />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);

// ------------------------------------------------------------------ Dialogs

const overlay = "fixed inset-0 z-40 bg-hero/50 animate-fade-in";
const panel =
  "fixed top-1/2 left-1/2 z-50 flex max-h-[90vh] w-[min(94vw,var(--w))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-lg border border-line bg-surface shadow-md animate-fade-in";

export function Modal({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  width = 520,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  width?: number;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className={overlay} />
        <Dialog.Content className={panel} style={{ ["--w" as string]: `${width}px` }} aria-describedby={description ? undefined : undefined}>
          <div className="flex items-start justify-between gap-3 border-b border-line px-6 py-5">
            <div>
              <Dialog.Title className="text-h2">{title}</Dialog.Title>
              {description ? <Dialog.Description className="mt-1 text-muted">{description}</Dialog.Description> : <Dialog.Description className="sr-only">{title}</Dialog.Description>}
            </div>
            <Dialog.Close aria-label="Close" className="rounded-sm p-1 text-muted hover:bg-subtle">
              <X className="size-5" aria-hidden />
            </Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
          {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line bg-canvas/60 px-6 py-4">{footer}</div>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Confirmation for irreversible actions; Cancel comes first for destructive ones (UX-UI.md §6.2.5). */
export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  variant = "primary",
  isSubmitting,
  error,
  onConfirm,
  onCancel,
  children,
}: {
  open: boolean;
  title: string;
  body: ReactNode;
  confirmLabel: string;
  variant?: "primary" | "destructive";
  isSubmitting?: boolean;
  error?: unknown;
  onConfirm: () => void;
  onCancel: () => void;
  children?: ReactNode;
}) {
  return (
    <AlertDialog.Root open={open} onOpenChange={(o) => !o && !isSubmitting && onCancel()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className={overlay} />
        <AlertDialog.Content className={panel} style={{ ["--w" as string]: "480px" }}>
          <div className="px-6 pt-6">
            <AlertDialog.Title className="text-h2">{title}</AlertDialog.Title>
            <AlertDialog.Description asChild>
              <div className="mt-2 text-ink-2">{body}</div>
            </AlertDialog.Description>
            {children && <div className="mt-3">{children}</div>}
            {error ? <ErrorBanner error={error} className="mt-3" /> : null}
          </div>
          <div className="mt-6 flex flex-wrap justify-end gap-2 border-t border-line bg-canvas/60 px-6 py-4">
            <AlertDialog.Cancel asChild>
              <Button variant="secondary" disabled={isSubmitting}>
                Cancel
              </Button>
            </AlertDialog.Cancel>
            <Button
              variant={variant === "destructive" ? "destructive" : "primary"}
              loading={isSubmitting}
              onClick={(e) => {
                e.preventDefault();
                onConfirm();
              }}
            >
              {confirmLabel}
            </Button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

/** Small hook for a confirm dialog's open / busy state. */
export function useConfirm() {
  const [open, setOpen] = useState(false);
  return useMemo(() => ({ open, show: () => setOpen(true), hide: () => setOpen(false) }), [open]);
}
