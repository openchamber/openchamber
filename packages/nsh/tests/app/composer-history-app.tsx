import "../../src/host/install";

import { host, mount, signal, Text, View } from "nsh";

import { opencodeClient } from "@/lib/opencode/client";
import { useConfigStore } from "@/stores/useConfigStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { createInputHistoryIdentity, createInputHistorySubmission, useInputHistoryStore } from "@/stores/useInputHistoryStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { ComposerHost } from "../../src/app/composer/ComposerHost";
import { ShortcutBridge } from "../../src/host/shortcut-bridge";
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
  if (scenario === "late-partial") useInputHistoryStore.getState().appendSubmissions(identity, [createInputHistorySubmission("Older prompt", [])]);
  else if (scenario !== "late") useInputHistoryStore.getState().appendSubmissions(identity, [
    createInputHistorySubmission("Read the retry helper", []),
    createInputHistorySubmission("Fix the retry in retry.ts", []),
  ]);
}

// "late": the chat's prompts are all there is to recall, and the server answers for them once the pointer enters
// "answer". "late-partial": this browser already knows the older one.
let answer = () => {};
if (scenario.startsWith("late")) {
  const answered = new Promise<void>((resolve) => { answer = resolve; });
  // Newer than what this browser recorded above: the history is ordered by time.
  const now = Date.now();
  const prompt = (id: string, text: string, order: number) => ({ info: { id, role: "user", time: { created: now + order * 1_000 } }, parts: [{ type: "text", text }] });
  // SAFETY: the prompt history reads a message's id, role, creation time and first text only.
  opencodeClient.getSessionMessages = (async () => {
    await answered;
    return { items: [prompt("m2", "Newest prompt", 2), prompt("m1", "Older prompt", 1)] };
  }) as never;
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
const session = signal(SESSION);

mount(() => (
  // The composer stands low, as in the app: what opens over it needs the room above.
  <View class="flex-1 justify-end bg-background">
    <ShortcutBridge />
    <ComposerHost sessionId={draft ? null : session()} directory={DIRECTORY} draft={draft} testID="composer-host"
      onFloatingPanelClearance={(value) => clearance.set(value ? String(value.clearance > 0) : "none")} />
    {/* Another chat takes the composer over, and the composer keeps the focus. */}
    <View testID="other-chat" class="h-8" onMouseEnter={() => session.set("ses-2")}><Text>{session()}</Text></View>
    <View testID="answer" class="h-8" onMouseEnter={() => answer()}><Text>answer</Text></View>
    <Text testID="clearance">{`clearance:${clearance()}`}</Text>
  </View>
));
