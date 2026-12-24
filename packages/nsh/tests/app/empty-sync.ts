import { bridgeSync } from "../../src/state/sync-bridge";

export function installEmptySync(directory: string): void {
  bridgeSync({ directory: () => directory, sessions: () => ({ entries: [] }), live: () => ({ loaded: true, items: [] }), load: async () => undefined });
}
