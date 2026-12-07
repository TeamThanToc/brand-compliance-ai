// Owner: M5 (Ownership.md). SCR-19 Notifications (FR-NOTIF-01): the person's own notifications; opening
// one marks it read and goes to its version or release.
import { Bell, Mail } from "lucide-react";
import { useState } from "react";
import { QueryError } from "../../app/errors";
import { useNotifications, useOpenNotification } from "../../app/NotificationBell";
import { EmptyState, LoadingBlock, PageHeader, Tabs, cx } from "../../components/ui";
import { EMAIL_STATUS_LABEL, EMPTY, NOTIFICATION_KIND_LABEL } from "../../lib/copy";
import { sgtDateTime } from "../../lib/format";

export function NotificationsPage() {
  const q = useNotifications();
  const open = useOpenNotification();
  const [filter, setFilter] = useState<"all" | "unread">("all");
  if (q.isPending) return <LoadingBlock rows={6} />;
  if (q.error) return <QueryError error={q.error} onRetry={() => void q.refetch()} />;
  const items = q.data.items.filter((n) => filter === "all" || !n.readAt);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader eyebrow="Inbox" title={`Notifications (${q.data.unreadCount} unread)`} subtitle="Updates about versions you prepared, review or release." />
      <div className="mb-3">
        <Tabs
          label="Notification filter"
          value={filter}
          onChange={setFilter}
          items={[
            { value: "all", label: "All", count: q.data.items.length },
            { value: "unread", label: "Unread", count: q.data.unreadCount },
          ]}
        />
      </div>
      {items.length === 0 ? (
        <EmptyState icon={<Bell className="size-8" aria-hidden />} title="Nothing here" body={EMPTY.notifications} />
      ) : (
        <ul className="divide-y divide-matte rounded-lg border border-line bg-surface">
          {items.map((n) => (
            <li key={n.id}>
              <button type="button" onClick={() => open(n)} className={cx("flex min-h-11 w-full items-start gap-3 px-4 py-3 text-left hover:bg-canvas", !n.readAt && "bg-info-bg/40")}>
                <span className={cx("mt-1.5 size-2.5 shrink-0 rounded-full", n.readAt ? "border border-line" : "bg-info-border")} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={cx("rounded-sm px-1.5 py-0.5 font-semibold", n.readAt ? "bg-subtle text-muted" : "bg-info-bg text-info-text")}>{n.readAt ? "Read" : "Unread"}</span>
                    <span className="font-medium text-ink-2">{NOTIFICATION_KIND_LABEL[n.kind]}</span>
                    <span className="text-muted tabular">{sgtDateTime(n.createdAt, false)}</span>
                    {n.emailStatus !== "none" && (
                      <span className={cx("inline-flex items-center gap-1", n.emailStatus === "failed" ? "text-fail-text" : "text-muted")}>
                        <Mail className="size-3.5" aria-hidden /> {EMAIL_STATUS_LABEL[n.emailStatus]}
                      </span>
                    )}
                  </span>
                  <span className={cx("mt-1 block text-body", !n.readAt && "font-semibold")}>{n.title}</span>
                  <span className="block text-sm text-ink-2">{n.message}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
