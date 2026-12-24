import { cleanup, signal, View } from "nsh";

import { useSpacesStore } from "@/lib/spaces/spaces-store";
import { useUIStore } from "@/stores/useUIStore";

import { probe } from "../probe";
import { applyLocale, locale, showLocale, t } from "../../src/lib/i18n";
import { SpacePlacesSettings, type SpacePlacesHost } from "../../src/ui/space-places-settings";
import { makeSpacePlacesScenario, spacePlacesSettingsStates, type SpacePlacesSettingsState } from "../../src/ui/space-places-settings.states";

function Fixture({ state }: { state: SpacePlacesSettingsState }) {
  const previousMobile = useUIStore.getState().isMobile;
  useUIStore.setState({ isMobile: state.mobile });
  cleanup(() => useUIStore.setState({ isMobile: previousMobile }));
  cleanup(useSpacesStore.subscribe((next, previous) => {
    if (next.deleteDialog && next.deleteDialog !== previous.deleteDialog) probe(`delete:${next.deleteDialog}`)();
  }));
  cleanup(() => useSpacesStore.getState().closeDeleteDialog());
  const localized = signal(state.variant !== "translated");
  if (state.variant === "translated") {
    const previous = locale();
    let active = true;
    void showLocale("fr").then((ready) => { if (active) localized.set(ready); });
    cleanup(() => {
      active = false;
      applyLocale(previous);
    });
  }
  const scenario = makeSpacePlacesScenario(state);
  const host: SpacePlacesHost = {
    listPlaces: scenario.listPlaces,
    readDisk: async (id) => {
      probe(`disk:${id}`)();
      return scenario.readDisk(id);
    },
    pullImage: async (id) => {
      probe(`pull:${id}`)();
      return scenario.pullImage();
    },
    cleanUpDisk: async (id) => {
      probe(`clean:${id}`)();
      return scenario.cleanUpDisk();
    },
    setMachine: async (machine) => {
      probe(`machine:${machine}`)();
      return scenario.setMachine(machine);
    },
    refreshJourney: async () => probe("refresh")(),
    reportSaveState: (status) => probe(`save:${status}`)(),
  };
  return (
    <View testID="fixture" class="self-start items-start bg-background p-4 text-foreground">
      <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
        {() => localized() ? <SpacePlacesSettings
          testID={state.id}
          host={host}
          spaces={scenario.spaces}
          journeyError={scenario.journeyError}
          failureText={(failure, params) => {
            if (!(failure instanceof Error) && failure.code === "docker_cli_missing") return params?.machine
              ? t("spaces.failure.dockerMissingOn", { machine: params.machine })
              : t("spaces.failure.dockerMissing");
            if (!(failure instanceof Error) && failure.code === "image_pull_failed") return t("spaces.failure.imagePull");
            return t("spaces.failure.unexpected", { message: failure.message });
          }}
          diskSize={(value) => new Map([
            [0, "0 B"], [340_000_000, "340 MB"], [1_000_000_000, "1 GB"], [2_000_000_000, "2 GB"],
          ]).get(value) ?? String(value)}
        /> : null}
      </View>
    </View>
  );
}

export function SpacePlacesSettingsFixture() {
  return <Fixture state={spacePlacesSettingsStates[0]} />;
}

export const spacePlacesSettingsFixtures = spacePlacesSettingsStates.slice(1).map((state) => [state.id, () => <Fixture state={state} />] as const);
