// Owner: Leader (Ownership.md) for the shell; each slot owns its src/modules/<module>/ folder.
// React + Vite SPA (UX-UI.md). Module screens live in src/modules/<module>/screens.tsx and are registered
// through the generated src/screens.gen.ts; pages call the DataAccessClient only (UX-UI.md §6.6).
import "@fontsource-variable/outfit";
// Vietnamese fallback (ADR-061): Outfit has no stacked diacritics; the browser only fetches Lexend's
// Vietnamese face, and only when such a character is on screen (unicode-range).
import "@fontsource-variable/lexend";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/600.css";
import "./styles.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router/dom";
import { router } from "./app/router";
import { ToastProvider } from "./components/feedback";
import { isApiError } from "./data/errors";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // An API answer (404, 403, 409 …) is final; only network-level failures are retried once.
      retry: (count, error) => !isApiError(error) && count < 1,
      refetchOnWindowFocus: false,
      staleTime: 5_000,
    },
  },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
);
