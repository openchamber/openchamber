import "../../src/host/install";

import { host, mount, signal, Text, View } from "nsh";

import { useSessionUIStore } from "@/sync/session-ui-store";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { DraftScreen, type DraftStartRequest } from "../../src/app/draft/DraftScreen";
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

const directory = signal("/work/app");
const announced = signal<string[]>([]);
const started = signal<DraftStartRequest[]>([]);

const draftTarget = select(useSessionUIStore, (state) => {
  const draft = state.newSessionDraft;
  return `${draft.target}:${draft.selectedProjectId ?? "-"}:${draft.directoryOverride ?? "-"}`;
});
const activeProject = select(useProjectsStore, (state) => state.activeProjectId ?? "-");
// The phone shell's derivation (case "derived"): the draft's own override, else the shell's directory.
const override = select(useSessionUIStore, (state) => state.newSessionDraft.directoryOverride);
const shown = () => (host.params.case === "derived" ? override() || directory() : directory());

function Press(props: { id: string; onPress: () => void }) {
  return (
    <View testID={props.id} role="button" accessibilityLabel={props.id} onPress={props.onPress}>
      <Text>{props.id}</Text>
    </View>
  );
}

mount(() => (
  <View class="flex-1">
    <DraftScreen
      testID="draft"
      directory={shown()}
      onStartSession={(request) => started.update((list) => [...list, request])}
      onDirectoryChange={(next) => announced.update((list) => [...list, next ?? "chat"])}
    />
    <Text testID="probe-draft" accessibilityLabel={draftTarget()}>{draftTarget()}</Text>
    <Text testID="probe-active" accessibilityLabel={activeProject()}>{activeProject()}</Text>
    <Text testID="probe-announced" accessibilityLabel={announced().join(",") || "none"}>{announced().join(",") || "none"}</Text>
    <Text testID="probe-started" accessibilityLabel={String(started().length)}>{String(started().length)}</Text>
    <Press id="shell-site" onPress={() => directory.set("/work/site")} />
  </View>
));
