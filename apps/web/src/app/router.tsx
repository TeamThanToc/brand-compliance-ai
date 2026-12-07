// Owner: Leader (Ownership.md). Routes (UX-UI.md §6.3.1, ADR-060): public screens, the signed-in shell
// with every module's screens from the generated registry, and the SCR-26 error routes.
import { createBrowserRouter, Navigate, Outlet, type RouteObject } from "react-router";
import { moduleScreens } from "../screens.gen";
import { AppShell } from "./AppShell";
import { RouteErrorBoundary, StatusPage } from "./errors";
import { isEnabled } from "./flags";
import type { ScreenDef } from "./screen";
import { RequireSession } from "./session";

const screens: ScreenDef[] = [...moduleScreens].filter((s) => isEnabled(s.flag));

const toRoute = (s: ScreenDef): RouteObject => ({ path: s.path, Component: s.Component, handle: { screen: s.id, title: s.title } });

export const router = createBrowserRouter([
  {
    errorElement: <RouteErrorBoundary />,
    children: [
      { element: <Outlet />, children: screens.filter((s) => s.public).map(toRoute) },
      {
        element: (
          <RequireSession>
            <AppShell screens={screens} />
          </RequireSession>
        ),
        errorElement: <RouteErrorBoundary />,
        children: [
          ...screens.filter((s) => !s.public).map(toRoute),
          { path: "/404", Component: StatusPage },
          { path: "/403", Component: StatusPage },
          { path: "/error", Component: StatusPage },
          { path: "*", element: <Navigate to="/404" replace /> },
        ],
      },
    ],
  },
]);
