import { host, View } from "nsh";

import { useGuestsStore } from "@/lib/guests/store";

import { CatalogExtensionsSection } from "../../src/ui/catalog-extensions-section";
import type { CatalogExtensionActions } from "../../src/ui/catalog-extensions-section";
import { catalogExtensionsSectionStates, catalogScenarios } from "../../src/ui/catalog-extensions-section.states";
import { probe } from "../probe";

const pendingResult = <T,>(): Promise<T> => new Promise<T>(() => undefined);

const actionsFor = (id: string): CatalogExtensionActions => ({
  loadCatalog: async () => probe(`${id}-load`)(),
  install: (gitUrl) => {
    probe(`${id}-install`)();
    probe(`${id}-install:${gitUrl}`)();
    return pendingResult();
  },
  update: () => {
    probe(`${id}-update`)();
    return pendingResult();
  },
  setEnabled: async (guestId, enabled) => {
    probe(`${id}-enable:${guestId}:${enabled}`)();
    return true;
  },
  uninstall: (guestId) => {
    probe(`${id}-uninstall`)();
    probe(`${id}-uninstall:${guestId}`)();
    return pendingResult();
  },
  closeTabs: probe(`${id}-close-tabs`),
  needsApproval: () => false,
});

export function CatalogExtensionsSectionFixture() {
  const scenario = Object.entries(catalogScenarios).find(([name]) => name === host.params.guests)?.[1] ?? catalogScenarios.default;
  useGuestsStore.setState({ guests: scenario.guests, status: scenario.status });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {catalogExtensionsSectionStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <CatalogExtensionsSection testID={state.id} extensionActions={actionsFor(state.id)} />
        </View>
      ))}
    </View>
  );
}
