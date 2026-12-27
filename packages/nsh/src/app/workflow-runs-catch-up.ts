import { selectWorkflowsShown } from "@/lib/workflows/availability";
import type { useWorkflowRunsStore } from "@/lib/workflows/store";
import { useUIStore } from "@/stores/useUIStore";

type RunsStore = Pick<typeof useWorkflowRunsStore, "getState" | "subscribe">;
type Status = "idle" | "loading" | "ready" | "error" | undefined;
type Read = { status(): Status; again(): Promise<void> };

const readsOf = (store: RunsStore): Read[] => {
  const { bySession, byDirectory } = store.getState();
  return [
    ...Object.keys(bySession).map((id) => ({
      status: () => store.getState().bySession[id]?.status,
      again: () => store.getState().load(id),
    })),
    ...Object.keys(byDirectory).map((key) => ({
      status: () => store.getState().byDirectory[key],
      again: () => store.getState().loadDirectory(key.split("\n")),
    })),
  ];
};

const readSettledAgain = (store: RunsStore, reads: Read[]) => {
  if (!selectWorkflowsShown(useUIStore.getState())) {
    store.getState().reloadLoaded();
    return;
  }
  for (const read of reads) {
    const status = read.status();
    if (status === "ready" || status === "error") void read.again();
  }
};

export function workflowRunsCatchUp(store: RunsStore) {
  let connected = false;
  let stopWaiting: (() => void) | undefined;
  const stop = () => {
    stopWaiting?.();
    stopWaiting = undefined;
  };
  const streamReady = () => {
    stop();
    if (connected) {
      store.getState().reloadLoaded();
      return;
    }
    connected = true;
    const reads = readsOf(store);
    let waiting = reads.filter((read) => read.status() === "loading");
    readSettledAgain(store, reads);
    if (waiting.length === 0) return;
    stopWaiting = store.subscribe(() => {
      const settled = waiting.filter((read) => read.status() !== "loading");
      if (settled.length === 0) return;
      waiting = waiting.filter((read) => !settled.includes(read));
      if (waiting.length === 0) stop();
      queueMicrotask(() => readSettledAgain(store, settled));
    });
  };
  return { streamReady, stop };
}
