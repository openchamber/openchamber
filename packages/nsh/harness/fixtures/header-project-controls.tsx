import { cleanup, computed, host, platform, signal, Text, View } from "nsh";

import type { ProjectActionsRunner } from "@/components/layout/useProjectActionsRunner";
import { useUIStore } from "@/stores/useUIStore";

import { label, locale, showLocale, t } from "../../src/lib/i18n";
import { HeaderProjectAction, HeaderProjectControls } from "../../src/ui/header-project-controls";
import {
  fixtureActions, HEADER_BUTTON_CLASS, HEADER_DIRECTORY, HEADER_PREFIX, HEADER_PROJECT,
  headerProjectControlsStates, headerRunOf, type HeaderProjectControlsState,
} from "../../src/ui/header-project-controls.states";
import { probe } from "../probe";

function Frame(props: { state: HeaderProjectControlsState; project: boolean; unassigned: boolean }) {
  const { state } = props;
  const picked = signal<string | null>(null);
  const running = signal(false);
  const recordAction = (verb: string, action: NonNullable<ProjectActionsRunner["shown"]>) =>
    probe(`${verb}:${state.id}:${JSON.stringify(action)}`)();
  const observe = () => {
    probe(`observe:${state.id}`)();
    return probe(`release:${state.id}`);
  };
  const runner = computed<ProjectActionsRunner | null>(() => {
    if (state.noRunner) return null;
    const { shown, actions } = fixtureActions(state, t("projectActions.actions.autoDiscover"));
    const current = actions.find(({ id }) => id === picked()) ?? shown;
    const runState = running() ? { ...state, shown: current, runStatus: "running" as const } : state;
    return {
      available: state.available,
      actions,
      shown: current,
      isLoading: state.isLoading === true,
      observe,
      runOf: (action) => headerRunOf(runState, action),
      select: (action) => {
        recordAction("select", action);
        picked.set(action.id);
      },
      run: () => undefined,
      stop: () => undefined,
      toggle: (action) => {
        recordAction("toggle", action);
        if (state.id === `${HEADER_PREFIX}-lifecycle`) running.set(!running());
      },
      openSettings: probe(`settings:${state.id}`),
    };
  });
  const actionProps = {
    testID: state.id,
    buttonClassName: HEADER_BUTTON_CLASS,
    runStartedByAgentByActionId: state.startedByAgent && state.shown && state.shown !== "auto" ? { [state.shown.id]: true } : undefined,
    previewUrl: state.previewUrl,
  };
  const shortcut = () => props.unassigned ? "" : undefined;
  return (
    <View testID={`${state.id}-frame`} class="flex-row items-center gap-1" style={{ width: state.width, direction: state.direction }}>
      {state.kind === "controls"
        ? <HeaderProjectControls {...actionProps} runner={runner()} allActionsShortcut={shortcut()}
            projectActionsContext={props.project ? { projectRef: HEADER_PROJECT, directory: HEADER_DIRECTORY } : null} />
        : <HeaderProjectAction {...actionProps} runner={runner()} allActionsShortcut={shortcut()} />}
    </View>
  );
}

export function HeaderProjectControlsFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  const project = signal(true);
  const unassigned = signal(false);
  const { openContextPreview } = useUIStore.getState();
  useUIStore.setState({ openContextPreview: (directory, url) => probe(`preview:${directory}:${url}`)() });
  cleanup(() => useUIStore.setState({ openContextPreview }));
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {headerProjectControlsStates.map((state) => <Frame state={state} project={project()} unassigned={unassigned()} />)}
      <View class="flex-row items-center gap-3 text-[13.5px] leading-[20px]">
        <View role="button" testID={`${HEADER_PREFIX}-scope`} onPress={() => project.set(!project())}>
          <Text>{t("layout.mainTab.chat")}</Text>
        </View>
        <View role="button" testID={`${HEADER_PREFIX}-${locale() === "uk" ? "language-ready" : "language"}`} onPress={() => void showLocale("uk")}>
          <Text>{label("uk")}</Text>
        </View>
        <View role="button" testID={`${HEADER_PREFIX}-unassign`} onPress={() => unassigned.set(true)}>
          <Text>{t("projectActions.header.allActions")}</Text>
        </View>
      </View>
    </View>
  );
}
