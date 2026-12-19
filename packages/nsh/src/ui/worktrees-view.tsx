import { Text, View } from "nsh";
import type { JSX } from "nsh";

import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { memo, select, snapshot } from "../state/bind";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { ScrollableOverlay } from "./scrollable-overlay";
import { WorktreeSectionContent } from "./worktree-section-content";

export type WorktreesViewProps = {
  renderSection?: (project: { id: string; path: string }) => JSX.Element;
  testID?: string;
};

export function WorktreesView(props: WorktreesViewProps = {}) {
  const projectId = select(useUIStore, (state) => state.worktreesPageProjectId);
  const projects = select(useProjectsStore, (state) => state.projects);
  const project = memo(() => {
    const id = projectId();
    return id ? projects().find((entry) => entry.id === id) ?? null : null;
  });
  const projectRef = memo(() => {
    const selected = project();
    return selected && { id: selected.id, path: selected.path };
  }, (left, right) => left?.id === right?.id && left?.path === right?.path);
  const label = () => t("sessions.sidebar.project.actions.newWorktree");

  const section = memo(() => {
    const ref = projectRef();
    if (!ref) return null;
    return props.renderSection ? props.renderSection(ref) : <WorktreeSectionContent projectRef={ref} />;
  });

  function openNewWorktree() {
    const selected = project();
    if (!selected) return;
    snapshot(useProjectsStore).setActiveProjectIdOnly(selected.id);
    snapshot(useUIStore).setNewWorktreeDialogOpen(true);
  }

  return () => project() ? (
    <View testID={props.testID} class="absolute inset-0 z-10 flex-col bg-background">
      <ScrollableOverlay outerClass="flex-1 min-h-0" contentClass="px-6 py-4" disableHorizontal>
        <View class="self-center w-full max-w-4xl gap-4">
          <View class="flex-row items-center">
            <Button
              testID={props.testID ? `${props.testID}-new` : undefined}
              size="sm"
              class={`px-2 ${FOCUS_FILL}`}
              accessibilityLabel={label()}
              onPress={openNewWorktree}
            >
              <Icon name="worktree" class="me-1 size-4" />
              <Text>{label()}</Text>
            </Button>
          </View>
          {section()}
        </View>
      </ScrollableOverlay>
    </View>
  ) : null;
}
