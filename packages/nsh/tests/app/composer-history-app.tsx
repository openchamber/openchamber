import "../../src/host/install";

import { host, mount, signal, Text, View } from "nsh";

import { useConfigStore } from "@/stores/useConfigStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { createInputHistoryIdentity, createInputHistorySubmission, useInputHistoryStore } from "@/stores/useInputHistoryStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { ComposerHost } from "../../src/app/composer/ComposerHost";
import { getRuntimeKey } from "../../src/state/runtime-switch";
import { installComposerContextProviders } from "./composer-context-providers";
import { installComposerSync } from "./composer-sync";

const SESSION = "ses-1";
const DIRECTORY = "/work/app";
installComposerContextProviders();
installComposerSync(DIRECTORY);
// "session": the session's composer; "draft-global" / "draft-session": a new-session draft with that history scope.
const scenario = String(host.params.case ?? "session");
const draft = scenario.startsWith("draft");

// The persisted input history of the session, as React's send leaves it. No server answers the
// transcript read here, so the history is these entries alone.
const identity = createInputHistoryIdentity(getRuntimeKey(), DIRECTORY, SESSION);
useInputHistoryStore.getState().applyScope(scenario === "draft-global" ? "global" : "session");
if (identity) {
  useInputHistoryStore.getState().clearSession(identity);
  useInputHistoryStore.getState().appendSubmissions(identity, [
    createInputHistorySubmission("Read the retry helper", []),
    createInputHistorySubmission("Fix the retry in retry.ts", []),
  ]);
}

// "autocomplete": one agent for `@` to complete, so the suggestions open.
if (scenario === "autocomplete") {
  // SAFETY: the composer's `@` completion reads an agent's name, description and hidden flag; the
  // catalog stays loaded so nothing replaces the agents.
  useConfigStore.setState({
    providersLoaded: true,
    agentsLoaded: true,
    agents: [{ name: "build", description: "Build agent", mode: "primary" }] as never,
    activateDirectory: async () => undefined,
    loadAgents: async () => true,
  } as never);
}

// The draft's own bucket, as React keys a new-session draft's history (its directory and "draft").
const draftIdentity = createInputHistoryIdentity(getRuntimeKey(), DIRECTORY, "draft");
if (draftIdentity) {
  useInputHistoryStore.getState().clearSession(draftIdentity);
  if (scenario === "draft-session") useInputHistoryStore.getState().appendSubmissions(draftIdentity, [createInputHistorySubmission("Draft-only prompt", [])]);
}

if (draft) {
  useProjectsStore.setState({ projects: [{ id: "p1", path: DIRECTORY, label: "App" }], activeProjectId: "p1" });
  useSessionUIStore.setState((state) => ({
    newSessionDraft: { ...state.newSessionDraft, open: true, target: "project", selectedProjectId: "p1", directoryOverride: DIRECTORY },
  }));
}

const clearance = signal("none");

mount(() => (
  <View class="flex-1 bg-background">
    <ComposerHost sessionId={draft ? null : SESSION} directory={DIRECTORY} draft={draft} testID="composer-host"
      onFloatingPanelClearance={(value) => clearance.set(value ? String(value.clearance > 0) : "none")} />
    <Text testID="clearance">{`clearance:${clearance()}`}</Text>
  </View>
));
