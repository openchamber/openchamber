import { bridgeI18n } from "../src/state/i18n-bridge";
import { bridgeSync } from "../src/state/sync-bridge";

export function bridgeUnitContexts(directory: string): void {
  bridgeSync({
    directory: () => directory,
    sessions: () => ({ entries: [] }),
    live: () => ({ loaded: false, items: [] }),
    load: async () => {},
  });
  bridgeI18n();
}
