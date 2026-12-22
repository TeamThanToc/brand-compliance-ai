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
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router/dom";
import { router } from "./app/router";
import { sessionRecheck } from "./app/session-expiry";
import { ToastProvider } from "./components/feedback";
import { isApiError } from "./data/errors";
import { isUnknownOutcome } from "./data/http";

// A FORBIDDEN answer may mean the session expired: read it again, so an expired session goes to Sign in.
const onRefused = sessionRecheck(() => queryClient);
const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({ onError: onRefused }),
  mutationCache: new MutationCache({
    onError: (error) => {
      onRefused(error);
      // The write may have been committed: read the records again so the screen shows what the server holds.
      if (isUnknownOutcome(error)) void queryClient.invalidateQueries();
    },
  }),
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
