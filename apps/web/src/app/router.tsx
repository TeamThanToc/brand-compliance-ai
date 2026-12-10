// Owner: Leader (Ownership.md). Routes (UX-UI.md §6.3.1, ADR-060): public screens, the signed-in shell
// with every module's screens from the generated registry, and the SCR-26 error routes.
import { useQuery } from "@tanstack/react-query";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { createBrowserRouter, Navigate, Outlet, type RouteObject } from "react-router";
import { toApiError } from "../data/errors";
import { request } from "../data/http";
import { moduleScreens } from "../screens.gen";
import { AppShell } from "./AppShell";
import { ErrorState, RouteErrorBoundary, StatusPage } from "./errors";
import { isEnabled, MOCK_FLAGS } from "./flags";
import type { ScreenDef } from "./screen";
import { RequireSession } from "./session";

const FlagsContext = createContext<Readonly<Record<string, boolean>> | undefined>(undefined);

function FlagsLoader() {
  const q = useQuery({
    queryKey: ["ops", "flags"],
    queryFn: () => request<{ flags: Record<string, boolean> }>("GET", "/api/flags"),
    enabled: !MOCK_FLAGS,
    staleTime: 60_000,
  });
  if (!MOCK_FLAGS && q.isPending) {
    return (
      <div className="flex min-h-screen items-center justify-center text-muted" aria-busy="true">
        Loading your workspace…
      </div>
    );
  }
  if (!MOCK_FLAGS && q.error) {
    return <ErrorState kind={500} requestId={toApiError(q.error).requestId} />;
  }
  return (
    <FlagsContext.Provider value={q.data?.flags}>
      <Outlet />
    </FlagsContext.Provider>
  );
}

function FlagGuard({ flag, children }: { flag?: string; children: ReactNode }) {
  const serverFlags = useContext(FlagsContext);
  if (!isEnabled(flag, serverFlags)) return <ErrorState kind={404} />;
  return <>{children}</>;
}

function FlaggedAppShell() {
  const serverFlags = useContext(FlagsContext);
  const screens = useMemo(() => [...moduleScreens].filter((s) => isEnabled(s.flag, serverFlags)), [serverFlags]);
  return (
    <RequireSession>
      <AppShell screens={screens} />
    </RequireSession>
  );
}

const toRoute = (s: ScreenDef): RouteObject => ({
  path: s.path,
  element: (
    <FlagGuard flag={s.flag}>
      <s.Component />
    </FlagGuard>
  ),
  handle: { screen: s.id, title: s.title },
});

export const router = createBrowserRouter([
  {
    element: <FlagsLoader />,
    errorElement: <RouteErrorBoundary />,
    children: [
      { element: <Outlet />, children: moduleScreens.filter((s) => s.public).map(toRoute) },
      {
        element: <FlaggedAppShell />,
        errorElement: <RouteErrorBoundary />,
        children: [
          ...moduleScreens.filter((s) => !s.public).map(toRoute),
          { path: "/404", Component: StatusPage },
          { path: "/403", Component: StatusPage },
          { path: "/error", Component: StatusPage },
          { path: "*", element: <Navigate to="/404" replace /> },
        ],
      },
    ],
  },
]);
