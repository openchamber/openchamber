import { host, signal, View } from "nsh";

import type { SettingsTargetArea } from "@/lib/settings/machine-target";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";

import { showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { SettingsProjectSelector } from "../../src/ui/settings-project-selector";
import { PROJECT_SELECTOR, projectSelectorStates } from "../../src/ui/settings-project-selector.states";
import { probe } from "../probe";

export function SettingsProjectSelectorFixture() {
  const initial = projectSelectorStates.find((state) => state.id === host.params.state) ?? projectSelectorStates[0];
  const scenario = signal(initial);
  const directory = signal(initial.directory);
  const setScenario = (state: typeof initial) => {
    useUIStore.setState({ isMobile: state.mobile === true });
    useProjectsStore.setState({ activeProjectId: state.projects[0]?.id ?? null });
    directory.set(state.directory);
    scenario.set(state);
  };
  setScenario(initial);

  const choose = (area: SettingsTargetArea, machine: string | null, next: string | null) => {
    probe(JSON.stringify([area, machine, next, useProjectsStore.getState().activeProjectId]))();
    directory.set(next);
  };
  return (
    <View testID="fixture" class="self-start items-start gap-4 bg-background p-4 text-foreground">
      <View class="flex-row flex-wrap gap-1">
        {projectSelectorStates.map((state) => (
          <Button testID={`${PROJECT_SELECTOR}-state-${state.id}`} label={state.id} size="xs" onPress={() => setScenario(state)} />
        ))}
        <Button testID={`${PROJECT_SELECTOR}-arabic`} label="العربية" size="xs" onPress={() => void showLocale("ar")} />
      </View>
      <View testID={`${PROJECT_SELECTOR}-frame`} style={{ width: scenario().width ?? 360, direction: scenario().direction ?? "ltr" }}>
        <SettingsProjectSelector
          testID={PROJECT_SELECTOR}
          area={scenario().area}
          isVSCode={scenario().vscode}
          projectChoices={scenario().projects}
          activeCheckout={scenario().activeCheckout}
          target={{ machine: scenario().machine ?? null, directory: directory(), directories: scenario().projects.map((project) => project.path) }}
          onSelectTarget={choose}
        />
      </View>
    </View>
  );
}
