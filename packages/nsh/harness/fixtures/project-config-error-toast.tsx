import { cleanup, host, signal, View } from "nsh";

import { useConfigStore } from "@/stores/useConfigStore";

import { showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { ProjectConfigErrorToast } from "../../src/ui/project-config-error-toast";
import {
  BROKEN_PROJECT,
  HEALTHY_PROJECT,
  PROJECT_CONFIG_TOAST_FRAME_HEIGHT,
  projectConfigToastState,
  projectConfigErrorToastStates,
} from "../../src/ui/project-config-error-toast.states";
import { probe } from "../probe";

export function ProjectConfigErrorToastFixture() {
  const state = projectConfigToastState(String(host.params.unit ?? ""));
  const { id, width, direction, error, locale } = state;
  const initial = useConfigStore.getState();
  const ready = signal(locale === "en");
  if (locale !== "en") void showLocale(locale).then((loaded) => ready.set(loaded));
  const pending = signal(false);
  let finish: ((success: boolean) => void) | undefined;
  useConfigStore.setState({
    activeDirectoryKey: error ? BROKEN_PROJECT : HEALTHY_PROJECT,
    projectConfigErrors: error ? { [BROKEN_PROJECT]: error } : {},
    loadProviders: async ({ directory, source } = {}) => {
      probe(`providers:${directory}:${source}`)();
    },
    loadAgents: ({ directory, source } = {}) => {
      probe(`agents:${directory}:${source}`)();
      return new Promise((resolve) => {
        pending.set(true);
        finish = (success) => {
          finish = undefined;
          if (success) useConfigStore.setState({ projectConfigErrors: {} });
          resolve(success);
          pending.set(false);
        };
      });
    },
  });
  cleanup(() => {
    finish?.(false);
    useConfigStore.setState(initial);
  });

  return (
    <View testID="fixture" class="relative bg-background text-foreground" style={{ width, height: PROJECT_CONFIG_TOAST_FRAME_HEIGHT, direction }}>
      <If when={ready()}>
        <ProjectConfigErrorToast testID={id} />
        <View class="items-start gap-2 p-4">
          <Button size="xs" label="Switch project" testID={`${id}-switch`} onPress={() => {
            const current = useConfigStore.getState().activeDirectoryKey;
            useConfigStore.setState({ activeDirectoryKey: current === BROKEN_PROJECT ? HEALTHY_PROJECT : BROKEN_PROJECT });
          }} />
          <If when={pending()}>
            <Button size="xs" label="Finish with an error" testID={`${id}-fail`} onPress={() => finish?.(false)} />
            <Button size="xs" label="Finish with a fix" testID={`${id}-fix`} onPress={() => finish?.(true)} />
          </If>
        </View>
      </If>
    </View>
  );
}

export const projectConfigToastFixtures = projectConfigErrorToastStates.map(({ id }) => [id, ProjectConfigErrorToastFixture] as const);
