import { cleanup, computed, signal, Text, View } from "nsh";

import { registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { useGuestsStore } from "@/lib/guests/store";
import { useUIStore } from "@/stores/useUIStore";

import { Button } from "../../src/ui/button";
import { IntegrationsPage } from "../../src/ui/integrations-page";
import { integrationsFixtureData, integrationsPageStates } from "../../src/ui/integrations-page.states";
import type { IntegrationsPageState } from "../../src/ui/integrations-page.states";
import { fixtureProviderSettings } from "../../src/ui/source-control-provider-card.states";
import { select } from "../../src/state/bind";
import { bridgeRuntimeAPIs } from "../../src/state/runtime-apis-bridge";
import { probe } from "../probe";

export function IntegrationsPageFixture() {
  const active = signal<IntegrationsPageState>(integrationsPageStates[0]);
  const api = bridgeRuntimeAPIs();
  const data = computed(() => integrationsFixtureData(active().id));
  const ui = useUIStore.getState();
  const catalogOpen = select(useUIStore, (state) => state.isIntegrationsCatalogOpen);
  const settingsOpen = select(useUIStore, (state) => state.isSettingsDialogOpen);
  const selectState = (state: IntegrationsPageState) => {
    const fixture = integrationsFixtureData(state.id);
    registerRuntimeAPIs({
      ...api,
      runtime: { ...api.runtime, isVSCode: fixture.isVSCodeRuntime },
      trackers: fixture.trackersAvailable && api.trackers ? { ...api.trackers, authStatus: async () => ({ connected: false }) } : undefined,
    });
    ui.setIntegrationsCatalogOpen(false);
    ui.setSettingsDialogOpen(true);
    useGuestsStore.setState({ runtimeKey: "integrations-fixture", status: fixture.isVSCodeRuntime ? "unsupported" : "ready", guests: fixture.guests });
    active.set(state);
  };
  selectState(integrationsPageStates[0]);
  cleanup(useUIStore.subscribe((next, previous) => {
    if (next.isIntegrationsCatalogOpen && !previous.isIntegrationsCatalogOpen) probe("browse")();
  }));
  return (
    <View testID="fixture" class="self-start gap-2 bg-background p-4">
      <View class="w-[720px] flex-row flex-wrap gap-2">
        {integrationsPageStates.map((state) => (
          <Button testID={`integrations-state-${state.id}`} variant="ghost" size="xs" label={state.label} onPress={() => selectState(state)} />
        ))}
      </View>
      <View
        testID={`integrations-state-selected-${active().id}`}
        style={{ width: active().width, height: 500, direction: data().direction }}
      >
        {catalogOpen() && !settingsOpen() ? <Text testID="integrations-catalog-open">Catalog open, Settings closed</Text> : (
          <IntegrationsPage
            testID="integrations-page"
            sourceControlProviders={data().sourceControlProviders}
            trackerDescriptors={data().trackerDescriptors}
            activeBuiltInGuests={data().activeBuiltInGuests}
            enterpriseMode={data().enterpriseMode}
            isVSCodeRuntime={data().isVSCodeRuntime}
            isMobile={data().isMobile}
            mobileSurface={data().mobileSurface}
            trackersAvailable={data().trackersAvailable}
            sourceControlCard={() => ({ sourceControlProviderSettings: fixtureProviderSettings })}
            trackerSettings={() => ({
              trackerAuth: {
                entry: { status: { connected: false }, isLoading: false, hasChecked: true },
                current: () => ({ connected: false }),
                refreshStatus: async () => ({ connected: false }),
                setStatus: () => undefined,
              },
            })}
            guestIntegrations={{ loadNotificationChannels: async () => [] }}
          />
        )}
      </View>
    </View>
  );
}
