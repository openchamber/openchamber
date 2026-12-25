import "../../src/host/install";

import { host, mount, signal, Text, View } from "nsh";

import { useInputStore } from "@/sync/input-store";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { DraftScreen } from "../../src/app/draft/DraftScreen";
import { select } from "../../src/state/bind";
import { installComposerContextProviders } from "./composer-context-providers";
import { installComposerSync } from "./composer-sync";

installComposerContextProviders();
installComposerSync("/work/app");
useProjectsStore.setState({
  projects: [
    { id: "p1", path: "/work/app", label: "App" },
    { id: "p2", path: "/work/site" },
  ],
  activeProjectId: "p1",
});

useSessionUIStore.getState().openNewSessionDraft(host.params.case === "new-chat" ? undefined : { selectedProjectId: "p1" });

const announced = signal<string[]>([]);
const requested = select(useInputStore, (state) => (state.pendingPresetSubmit ? `${state.pendingPresetSubmit.type}:${state.pendingPresetSubmit.text}` : "0"));

const draftTarget = select(useSessionUIStore, (state) => {
  const draft = state.newSessionDraft;
  return `${draft.target}:${draft.selectedProjectId ?? "-"}:${draft.directoryOverride ?? "-"}`;
});
const activeProject = select(useProjectsStore, (state) => state.activeProjectId ?? "-");

mount(() => (
  <View class="flex-1">
    <DraftScreen
      testID="draft"
      onDirectoryChange={(next) => announced.update((list) => [...list, next ?? "chat"])}
    />
    <Text testID="probe-draft" accessibilityLabel={draftTarget()}>{draftTarget()}</Text>
    <Text testID="probe-active" accessibilityLabel={activeProject()}>{activeProject()}</Text>
    <Text testID="probe-announced" accessibilityLabel={announced().join(",") || "none"}>{announced().join(",") || "none"}</Text>
    <Text testID="probe-started" accessibilityLabel={requested()}>{requested()}</Text>
  </View>
));
