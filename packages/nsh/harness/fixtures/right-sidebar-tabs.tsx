import { cleanup, signal, View } from "nsh";

import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { applyLocale, locale, showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { ProjectContextPanel } from "../../src/ui/right-sidebar-tabs";
import { project, rightSidebarTabsStates, sessionId, type SidebarState } from "../../src/ui/right-sidebar-tabs.states";
import { probe } from "../probe";

function Fixture({ state }: { state: SidebarState }) {
  const projects = useProjectsStore.getState();
  const session = useSessionUIStore.getState();
  useProjectsStore.setState({ projects: [{ ...project, label: "Workspace App" }], activeProjectId: project.id });
  const choose = (id: string) => useSessionUIStore.setState({ currentSessionId: id, currentSessionDirectory: state.directory });
  choose(sessionId);
  cleanup(() => {
    useProjectsStore.setState(projects);
    useSessionUIStore.setState({ currentSessionId: session.currentSessionId, currentSessionDirectory: session.currentSessionDirectory });
  });
  const ready = signal(state.variant !== "rtl");
  if (state.variant === "rtl") {
    const previous = locale();
    let active = true;
    void showLocale("ar").then((ok) => { if (active) ready.set(ok); });
    cleanup(() => {
      active = false;
      applyLocale(previous);
    });
  }
  return (
    <View testID="fixture" class="items-start bg-background p-4">
      {state.variant === "plan" ? (
        <View class="flex-row gap-2">
          <Button testID={`${state.id}-leave`} label="Switch session" onPress={() => choose("ses_other")} />
          <Button testID={`${state.id}-return`} label="Return to plan" onPress={() => choose(sessionId)} />
        </View>
      ) : null}
      <View testID={`${state.id}-frame`} style={{ width: state.width, height: 540, direction: state.variant === "rtl" ? "rtl" : "ltr" }}>
        {() => ready() ? (
          <ProjectContextPanel
            testID={state.id}
            projectRef={state.project}
            visible={state.visible}
            canCreateWorktree={state.project?.id === project.id}
            plan={state.plan}
            onActionComplete={probe("completed")}
            onOpenPlan={(plan) => probe(`plan:${plan.projectRef.id}:${plan.id}`)()}
          />
        ) : null}
      </View>
    </View>
  );
}

export function ProjectContextPanelFixture() {
  return <Fixture state={rightSidebarTabsStates[0]} />;
}

export const rightSidebarTabsFixtures = rightSidebarTabsStates.slice(1).map((state) => [state.id, () => <Fixture state={state} />] as const);
