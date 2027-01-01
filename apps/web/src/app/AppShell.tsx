// Owner: Leader (Ownership.md). AppShell (UX-UI.md §6.2.5, §6.3.2): skip link, top bar with role-aware
// primary navigation, campaign switcher, notification bell, user menu, mobile drawer and toasts.
import { useMutation, useQuery } from "@tanstack/react-query";
import { ChevronDown, LogOut, Menu, X } from "lucide-react";
import { Dialog, DropdownMenu } from "radix-ui";
import { Suspense, useState } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router";
import { CampaignStatusBadge, RoleChips } from "../components/badges";
import { Wordmark } from "../components/brand";
import { LoadingBlock, cx } from "../components/ui";
import { api, MOCK_MODE } from "../data/client";
import { backgroundRefresh } from "../data/background-refresh";
import { isOrgAdmin } from "../lib/permissions";
import { DemoPanel } from "./DemoPanel";
import { NotificationBell } from "./NotificationBell";
import type { NavEntry, ScreenDef } from "./screen";
import { useMe, useResetSession } from "./session";

function useNavCounts(keys: Set<NonNullable<NavEntry["countKey"]>>) {
  const review = useQuery({ queryKey: ["review", "queue", {}], queryFn: () => api.listReviewQueue(), enabled: keys.has("reviewQueue"), ...backgroundRefresh });
  const releases = useQuery({ queryKey: ["release", "candidates"], queryFn: () => api.listReleaseCandidates(), enabled: keys.has("releases"), ...backgroundRefresh });
  const escalations = useQuery({ queryKey: ["review", "escalations"], queryFn: () => api.listEscalations(), enabled: keys.has("escalations"), ...backgroundRefresh });
  return {
    reviewQueue: review.data?.length,
    releases: releases.data?.filter((r) => r.canRelease).length,
    escalations: escalations.data?.length,
  };
}

function NavItems({ items, counts, onNavigate, vertical }: { items: ScreenDef[]; counts: Record<string, number | undefined>; onNavigate?: () => void; vertical?: boolean }) {
  return (
    <ul className={cx("flex", vertical ? "flex-col gap-1" : "items-stretch gap-0.5 self-stretch")}>
      {items.map((s) => {
        const Icon = s.nav!.icon;
        const count = s.nav!.countKey ? counts[s.nav!.countKey] : undefined;
        return (
          <li key={s.id} className={vertical ? undefined : "flex"}>
            <NavLink
              to={s.path}
              end={s.path === "/"}
              onClick={onNavigate}
              className={({ isActive }) =>
                cx(
                  "flex items-center gap-2 text-[15px] font-medium whitespace-nowrap no-underline transition-colors duration-[120ms]",
                  vertical
                    ? cx("rounded-md px-3 py-2", isActive ? "bg-brand-subtle text-ink" : "text-ink-2 hover:bg-subtle")
                    : cx("border-b-2 px-2.5 pt-0.5", isActive ? "border-brand text-ink" : "border-transparent text-ink-2 hover:text-ink"),
                )
              }
            >
              {vertical && <Icon className="size-4" aria-hidden />}
              {s.nav!.label}
              {count !== undefined && count > 0 && (
                <span className="grid h-5 min-w-5 place-items-center rounded-full bg-brand px-1.5 text-[11px] font-semibold text-surface tabular">{count}</span>
              )}
            </NavLink>
          </li>
        );
      })}
    </ul>
  );
}

function CampaignSwitcher({ onNavigate }: { onNavigate?: () => void }) {
  const { data } = useQuery({ queryKey: ["campaigns", "list"], queryFn: () => api.listCampaigns() });
  const navigate = useNavigate();
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger className="flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[15px] font-medium whitespace-nowrap text-ink-2 hover:text-ink data-[state=open]:text-ink">
        Campaigns <ChevronDown className="size-4 opacity-70" aria-hidden />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={6} className="z-50 min-w-64 animate-fade-in rounded-[12px] border border-line bg-surface p-1.5 shadow-md">
          {(data ?? []).map((c) => (
            <DropdownMenu.Item
              key={c.id}
              onSelect={() => {
                onNavigate?.();
                void navigate(`/campaigns/${c.id}`);
              }}
              className="flex cursor-pointer items-center justify-between gap-3 rounded-md px-3 py-2 text-sm outline-none data-[highlighted]:bg-subtle"
            >
              <span>{c.name}</span>
              <CampaignStatusBadge status={c.status} />
            </DropdownMenu.Item>
          ))}
          {data?.length === 0 && <p className="px-3 py-2 text-sm text-muted">No campaigns yet.</p>}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function UserMenu() {
  const me = useMe();
  const resetSession = useResetSession();
  const navigate = useNavigate();
  const signOut = useMutation({
    mutationFn: () => api.signOut(),
    onSuccess: () => {
      resetSession(null);
      void navigate("/sign-in");
    },
  });
  const roles = [...new Set(Object.values(me.campaignRoles).flat())];
  const initials = me.user.displayName
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2);
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger className="flex items-center gap-2 rounded-md px-1.5 py-1 hover:bg-subtle">
        <span aria-hidden className="flex size-8 items-center justify-center rounded-full bg-brand text-[13px] font-medium text-surface">{initials}</span>
        <span className="sr-only text-sm font-medium text-ink lg:not-sr-only">{me.user.displayName}</span>
        <span className="sr-only">, account menu</span>
        <ChevronDown className="hidden size-4 text-muted lg:inline" aria-hidden />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={6} className="z-50 w-72 animate-fade-in rounded-[12px] border border-line bg-surface p-1.5 shadow-md">
          <div className="px-3 py-2">
            <p className="font-medium">{me.user.displayName}</p>
            <p className="text-xs text-muted">{me.user.email}</p>
            <div className="mt-2">
              <RoleChips roles={roles} orgAdmin={isOrgAdmin(me)} />
            </div>
          </div>
          <DropdownMenu.Separator className="my-1 h-px bg-line" />
          <DropdownMenu.Item
            onSelect={() => signOut.mutate()}
            className="flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-sm outline-none data-[highlighted]:bg-subtle"
          >
            <LogOut className="size-4" aria-hidden /> Sign out
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function AppShell({ screens }: { screens: ScreenDef[] }) {
  const me = useMe();
  const [drawer, setDrawer] = useState(false);
  const nav = screens.filter((s) => s.nav && s.nav.show(me)).sort((a, b) => a.nav!.order - b.nav!.order);
  const counts = useNavCounts(new Set(nav.map((s) => s.nav!.countKey).filter((k) => k !== undefined)));

  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only z-50 rounded-md bg-brand px-3 py-2 text-surface focus:not-sr-only focus:fixed focus:top-2 focus:left-2">
        Skip to main content
      </a>
      <header className="sticky top-0 z-30 border-b border-line bg-canvas/95 backdrop-blur no-print">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-4 px-4 md:px-6">
          <button type="button" className="rounded-md p-2 text-ink-2 hover:bg-subtle md:hidden" aria-label="Open navigation" onClick={() => setDrawer(true)}>
            <Menu className="size-5" aria-hidden />
          </button>
          <Link to="/" className="shrink-0 no-underline" aria-label="Brand Compliance AI home">
            <Wordmark />
          </Link>
          <nav aria-label="Primary" className="ml-4 hidden min-w-0 flex-1 items-stretch gap-1 self-stretch overflow-x-auto md:flex">
            <NavItems items={nav.filter((s) => s.nav!.order < 20)} counts={counts} />
            <CampaignSwitcher />
            <NavItems items={nav.filter((s) => s.nav!.order >= 20)} counts={counts} />
          </nav>
          <div className="ml-auto flex items-center gap-1 md:ml-0">
            <NotificationBell />
            <UserMenu />
          </div>
        </div>
      </header>

      <Dialog.Root open={drawer} onOpenChange={setDrawer}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 animate-fade-in bg-hero/50 md:hidden" />
          <Dialog.Content className="fixed inset-y-0 left-0 z-50 flex w-72 animate-fade-in flex-col gap-3 bg-canvas p-4 shadow-md md:hidden">
            <div className="flex items-center justify-between">
              <Dialog.Title className="text-h3">Navigation</Dialog.Title>
              <Dialog.Description className="sr-only">Primary navigation</Dialog.Description>
              <Dialog.Close aria-label="Close navigation" className="rounded-md p-1 hover:bg-subtle">
                <X className="size-5" aria-hidden />
              </Dialog.Close>
            </div>
            <nav aria-label="Primary">
              <NavItems items={nav} counts={counts} vertical onNavigate={() => setDrawer(false)} />
              <div className="mt-2">
                <CampaignSwitcher onNavigate={() => setDrawer(false)} />
              </div>
            </nav>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <main id="main" tabIndex={-1} className="mx-auto max-w-[1440px] px-4 py-8 outline-none md:px-6">
        <Suspense fallback={<LoadingBlock rows={6} />}>
          <Outlet />
        </Suspense>
      </main>
      {MOCK_MODE && <DemoPanel currentUserId={me.user.id} />}
    </div>
  );
}
