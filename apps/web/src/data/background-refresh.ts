// Owner: Leader (Ownership.md). How the header counts, the queue and the notifications stay fresh. Every refresh costs
// the Worker CPU time that Workers Free limits (DevOps-SRE.md), so it is slow in the background and immediate when
// the person comes back to the tab. An action in the app still updates the lists at once.
const EVERY_MS = 60_000;
const WHILE_FAILING_MS = 120_000;

export const backgroundRefresh = {
  refetchInterval: (query: { state: { status: string } }) => (query.state.status === "error" ? WHILE_FAILING_MS : EVERY_MS),
  refetchOnWindowFocus: true,
} as const;
