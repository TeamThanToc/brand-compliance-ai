// Owner: Leader (Ownership.md). Header bell with the unread count and the latest items (FR-NOTIF-01,
// UX-UI.md §6.2.5). Opening an item marks it read and goes to its version.
import type { Notification } from "@bcai/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { notificationInterval } from "./session-expiry";
import { Bell } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useNavigate } from "react-router";
import { api } from "../data/client";
import { NOTIFICATION_KIND_LABEL } from "../lib/copy";
import { age } from "../lib/format";
import { cx } from "../components/ui";

export const NOTIFICATIONS_KEY = ["notifications", "list"] as const;

export function useNotifications() {
  return useQuery({ queryKey: NOTIFICATIONS_KEY, queryFn: () => api.listNotifications(), refetchInterval: (q) => notificationInterval(q.state.status) });
}

export function useOpenNotification() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const mark = useMutation({
    mutationFn: (id: string) => api.markNotificationRead(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["notifications"] }),
  });
  return (n: Notification) => {
    if (!n.readAt) mark.mutate(n.id);
    void navigate(n.targetUrl);
  };
}

export function NotificationBell() {
  const { data } = useNotifications();
  const open = useOpenNotification();
  const navigate = useNavigate();
  const unread = data?.unreadCount ?? 0;
  const recent = data?.items.slice(0, 6) ?? [];
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
          className="relative rounded-md p-2 text-ink-2 hover:bg-subtle"
        >
          <Bell className="size-5" aria-hidden />
          {unread > 0 && (
            <span key={unread} className="absolute -top-0.5 -right-0.5 min-w-5 animate-[rise-in_120ms_var(--ease-standard)] rounded-full bg-fail-border px-1 text-center text-xs leading-5 font-semibold text-white tabular">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={6} className="z-50 w-[min(92vw,380px)] animate-fade-in rounded-lg border border-line bg-surface p-1 shadow-md">
          <div className="flex items-center justify-between px-3 py-2">
            <span className="text-h3">Notifications</span>
            <span className="text-xs text-muted">{unread} unread</span>
          </div>
          <DropdownMenu.Separator className="my-1 h-px bg-matte" />
          {recent.length === 0 && <p className="px-3 py-4 text-sm text-muted">You have no notifications yet.</p>}
          {recent.map((n) => (
            <DropdownMenu.Item
              key={n.id}
              onSelect={() => open(n)}
              className={cx("flex cursor-pointer flex-col gap-0.5 rounded-md px-3 py-2 outline-none data-[highlighted]:bg-subtle", !n.readAt && "bg-info-bg/50")}
            >
              <span className="flex items-center gap-2 text-xs text-muted">
                {!n.readAt && <span className="size-2 rounded-full bg-info-border" aria-label="Unread" />}
                {NOTIFICATION_KIND_LABEL[n.kind]} · {age(n.createdAt)} ago
              </span>
              <span className="text-sm text-ink">{n.message}</span>
            </DropdownMenu.Item>
          ))}
          <DropdownMenu.Separator className="my-1 h-px bg-matte" />
          <DropdownMenu.Item onSelect={() => void navigate("/notifications")} className="cursor-pointer rounded-md px-3 py-2 text-sm font-medium text-brand outline-none data-[highlighted]:bg-subtle">
            View all notifications
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
