import "../../src/host/install";

import { host, mount, signal, Text, untracked, View } from "nsh";
import type { InputRef } from "nsh";
import { Input } from "nsh/base";

import { createChatDraftIdentity, writeChatDraft } from "@/lib/chatDraftPersistence";
import { useConfigStore } from "@/stores/useConfigStore";
import { clearLastActiveSession, persistLastActiveSession } from "@/sync/last-session-cache";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { useDirectoryStore } from "@/stores/useDirectoryStore";

import { fixtureCatalog } from "../../harness/model-catalog";
import { ComposerHost } from "../../src/app/composer/ComposerHost";
import { FirstKeys, RestOfWindow } from "../../src/desktop/first-keys";
import { StartupScreen } from "../../src/desktop/startup-screen";
import { select } from "../../src/state/bind";
import { getRuntimeKey } from "../../src/state/runtime-switch";
import { modelControlsSeed } from "../../src/ui/model-controls.states";
import { installComposerContextProviders } from "./composer-context-providers";
import { installComposerSync } from "./composer-sync";

const DIRECTORY = "/work/app";
const SESSION = "ses_first";

installComposerContextProviders();
installComposerSync(DIRECTORY, [{ id: SESSION, projectId: "p1", directory: DIRECTORY, title: "First", created: 1, updated: 1, busy: false, cost: 0, subagents: 0, additions: 0, deletions: 0 }]);
const activateCatalog = () => useConfigStore.setState({
  ...JSON.parse(JSON.stringify({ ...modelControlsSeed, providers: fixtureCatalog(modelControlsSeed.providers) })),
  activeDirectoryKey: DIRECTORY,
});
useConfigStore.setState({ activateDirectory: async () => activateCatalog() });
useDirectoryStore.getState().setDirectory(DIRECTORY, { showOverlay: false });
activateCatalog();
if (host.params.last === "1") persistLastActiveSession(getRuntimeKey(), { sessionId: SESSION, directory: null });

const saved = String(host.params.saved ?? "");
if (saved) writeChatDraft(createChatDraftIdentity(getRuntimeKey(), DIRECTORY, SESSION), saved, []);

// The test host's fields have no caret, so the app shows where the last one was put.
const selected = signal("none");
let watched = false;
const watchSelections = (field: InputRef | null) => {
  if (!field || watched) return;
  watched = true;
  const fields: InputRef = Object.getPrototypeOf(field);
  const place = fields.setSelection;
  fields.setSelection = function (this: InputRef, start, end = start) {
    selected.set(`${start}-${end}`);
    place.call(this, start, end);
  };
};

const store = () => useSessionUIStore.getState();
const session = select(useSessionUIStore, (state) => state.currentSessionId);
const draftOpen = select(useSessionUIStore, (state) => state.newSessionDraft.open);
const shell = signal(false);
host.on("shell", () => {
  store().openNewSessionDraft({ automatic: true });
  shell.set(true);
});
host.on("chat", () => {
  store().closeNewSessionDraft();
  useSessionUIStore.setState({ currentSessionId: SESSION, currentSessionDirectory: DIRECTORY });
});
host.on("gone", () => clearLastActiveSession(getRuntimeKey()));

const Center = () => <>{() => {
  const id = session();
  const draft = draftOpen();
  if (!draft && !id) return null;
  return untracked(() => <ComposerHost sessionId={draft ? null : id} directory={DIRECTORY} draft={draft} testID="composer-host" />);
}}</>;

mount(() => (
  <View class="flex-1 bg-background">
    <FirstKeys />
    {saved ? <><Input testID="watched" ref={watchSelections} /><Text>{`selected ${selected()}`}</Text></> : null}
    <RestOfWindow>{() => <>{shell() ? <View class="flex-1"><Text>{draftOpen() ? "Draft" : `Chat ${session()}`}</Text><Center /></View>
      : <StartupScreen failure="" onRestart={() => undefined} />}</>}</RestOfWindow>
  </View>
));
