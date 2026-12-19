import "../../src/host/install";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { bridgeSync } from "../../src/state/sync-bridge";
import { bridgeRuntimeAPIs } from "../../src/state/runtime-apis-bridge";

/** Screens with a local data source still mount hooks that read the shell's providers. */
export function installScreenProviders(directory: string) {
  bridgeRuntimeAPIs();
  bridgeSync({
    directory: () => directory,
    sessions: () => ({ entries: [] }),
    live: () => ({ loaded: true, items: [] }),
    load: async () => {},
  });
  bridgeI18n();
}
