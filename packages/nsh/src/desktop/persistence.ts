import { settleStorageWrites } from "../state/storage";

export async function desktopCleanupDeadline(operation: Promise<unknown>): Promise<void> {
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      operation,
      new Promise<void>((resolve) => { deadline = setTimeout(resolve, 500); }),
    ]);
  } finally {
    if (deadline !== undefined) clearTimeout(deadline);
  }
}

export async function flushDesktopState(): Promise<void> {
  const writes: PromiseLike<unknown>[] = [];
  window.dispatchEvent(new CustomEvent("openchamber:flush-persisted-state", {
    detail: { waitUntil: (operation: PromiseLike<unknown>) => writes.push(operation) },
  }));
  // The shared storage listener queues its flush in a microtask.
  return desktopCleanupDeadline(Promise.allSettled(writes).then(settleStorageWrites));
}
