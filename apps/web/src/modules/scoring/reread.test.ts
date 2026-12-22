import { focusManager, QueryClient, QueryObserver } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { progressRefetch } from "./polling";

it("FR-SCORE-13 reads progress again when the person returns to the tab, even if the app default does not", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, staleTime: 60_000 } } });
  client.mount();
  const read = vi.fn(async () => "running");
  const stop = new QueryObserver(client, { queryKey: ["progress"], queryFn: read, ...progressRefetch }).subscribe(() => {});
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
  focusManager.setFocused(false);
  focusManager.setFocused(true);
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  stop();
  client.unmount();
  focusManager.setFocused(undefined);
});
