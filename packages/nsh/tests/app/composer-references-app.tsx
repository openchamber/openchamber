import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { guestComposerReference } from "@/components/chat/composer/composerReferences";
import { usePendingComposerReferences } from "@/components/chat/composer/pendingComposerReferences";
import { readLinkedReferences } from "@/components/chat/composer/linkedReferenceDrafts";
import { createChatDraftIdentity } from "@/lib/chatDraftPersistence";
import { useGuestDialogStore } from "@/lib/guests/dialog-store";
import { useGuestItemStore } from "@/lib/guests/item-store";
import { useGuestsStore } from "@/lib/guests/store";
import { opencodeClient } from "@/lib/opencode/client";
import { useConfigStore } from "@/stores/useConfigStore";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useInputStore } from "@/sync/input-store";

import { recordProbe } from "../../harness/probe";
import { ComposerHost } from "../../src/app/composer/ComposerHost";
import { takeComposerContext } from "../../src/app/composer/composer-context";
import { createComposerReferences } from "../../src/app/composer/composer-references";
import { readReferenceLinks } from "../../src/app/composer/read-reference-links";
import { getRuntimeKey } from "../../src/state/runtime-switch";
import { Button } from "../../src/ui/button";
import { Composer, type ComposerApi } from "../../src/ui/composer/Composer";
import { Toaster } from "../../src/ui/sonner";
import { catalogFor } from "./composer-context-catalog";
import { installComposerContextProviders } from "./composer-context-providers";
import { installComposerSync } from "./composer-sync";

const DIRECTORY = "/work/app";
const session = signal("ses_1");
const issue = (number: number) => ({
  kind: "repository-issue" as const, provider: "github" as const, number, title: `Issue ${number}`,
  url: `https://github.com/acme/app/issues/${number}`, contextText: `Body of ${number}`,
});
const identity = (id: string) => createChatDraftIdentity(getRuntimeKey(), DIRECTORY, id);
const answer = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (!url.includes("/links")) return answer(input, init);
  const body = input instanceof Request ? await input.clone().text() : String(init?.body ?? "");
  recordProbe(`saved:${url.match(/ses_\w+/)?.[0]}:${[...new Set(body.match(/issues\/\d+/g))].join(",")}`);
  return Response.json({ metadata: {} });
};
const openClosedComposer = signal(false);
const sideFolder = signal<string | null>(null);
let closed: ComposerApi | null = null;
const report = (id: string) => recordProbe(`linked:${id}:${readLinkedReferences(identity(id)).map((entry) => (entry.kind === "repository-issue" ? entry.number : entry.kind)).join(",")}`);

const TICKET = { providerId: "desk", id: "T-2", title: "Ticket", url: "https://desk.example/T-2", text: "Ticket body" };
function MachineChip() {
  const references = createComposerReferences({
    directory: () => "/nodes/abcdef012345/srv/app", sessionId: () => "ses_machine", workDraftId: () => null, target: () => null,
    key: () => "machine", aside: () => false, shell: () => false, api: () => null,
  });
  return <Button testID="machine-chip" label="Machine chip" onPress={() => {
    useGuestsStore.setState({ status: "ready", runtimeKey: getRuntimeKey(), guests: [
      { id: "desk", name: "Desk", icon: "window", entry: "panel/index.html", attach: "dialog", capabilities: { requested: [], granted: [] } },
    ] });
    readReferenceLinks.set(TICKET.url, guestComposerReference(TICKET));
    references.openLink(TICKET.url);
    recordProbe(`opened-here:${references.pickerOpen() || useGuestDialogStore.getState().request !== null || Object.keys(useGuestItemStore.getState().pendingItemByGuest).length > 0}`);
  }} />;
}

installComposerContextProviders();
installComposerSync(DIRECTORY, ["ses_1", "ses_2"].map((id) => ({
  id, projectId: "p1", directory: DIRECTORY, title: id, created: 1, updated: 1, busy: false, cost: 0, subagents: 0, additions: 0, deletions: 0,
})));
const activateLiveCatalog = () => useConfigStore.setState({ ...catalogFor("live"), activeDirectoryKey: DIRECTORY, settingsDefaultsLoaded: true });
useConfigStore.setState({ activateDirectory: async () => activateLiveCatalog() });
useDirectoryStore.getState().setDirectory(DIRECTORY, { showOverlay: false });
activateLiveCatalog();
opencodeClient.getLocationAvailability = async () => "available";
opencodeClient.addSessionNote = async (note) => recordProbe(`note:${note.sessionId}`);

mount(() => (
  <View class="flex-1 bg-background">
    <Text testID="shown">{session()}</Text>
    <Button testID="switch" label="Switch" onPress={() => session.update((id) => (id === "ses_1" ? "ses_2" : "ses_1"))} />
    <Button testID="hand-here" label="Here" onPress={() => usePendingComposerReferences.getState().push([issue(21)], { kind: "session", sessionId: session() })} />
    <Button testID="hand-second" label="Second" onPress={() => usePendingComposerReferences.getState().push([issue(22)], { kind: "session", sessionId: "ses_2" })} />
    <Button testID="guest" label="Guest" onPress={() => useInputStore.getState().setPendingGuestIssue({ providerId: "tasks", id: "T-1", title: "Task", url: "https://tasks.example/T-1", text: "Task body" })} />
    <Button testID="show-side" label="Side" onPress={() => sideFolder.set(DIRECTORY)} />
    <Button testID="show-side-elsewhere" label="Side elsewhere" onPress={() => {
      const { agents, agentsLoaded, providers, providersLoaded } = catalogFor("other");
      useConfigStore.setState((state) => ({ directoryScoped: { ...state.directoryScoped, "/work/other": { ...state.directoryScoped["/work/other"], agents, agentsLoaded, providers, providersLoaded } } }));
      sideFolder.set("/work/other");
    }} />
    <Button testID="guest-side" label="Guest side" onPress={() => useInputStore.getState().setPendingGuestIssue({ providerId: "tasks", id: "T-3", title: "Task", url: "https://tasks.example/T-3", text: "Task body" }, "ses_2")} />
    <Button testID="closed" label="Closed" onPress={() => openClosedComposer.set(true)} />
    {() => openClosedComposer() ? <Composer bare inputShown={false} testID="closed-composer" onReady={(api) => { closed = api; }} /> : null}
    <Button testID="put-link" label="Put link" onPress={() => {
      closed?.setDraft({ text: "look at", attachments: [] }, true);
      closed?.insertInline("https://github.com/acme/app/issues/40");
    }} />
    <Button testID="closed-text" label="Closed text" onPress={() => recordProbe(`closed:${closed?.text().trim()}`)} />
    <Button testID="report" label="Report" onPress={() => { report("ses_1"); report("ses_2"); }} />
    <Button testID="read-link" label="Read" onPress={() => {
      const link = "https://github.com/acme/app/issues/30#issuecomment-1";
      readReferenceLinks.set(link, issue(30));
      recordProbe(`taken:${takeComposerContext(null, identity("ses_1"), `see ${link}`).parts.map((part) => part.text).join("|")}`);
      recordProbe(`plain:${takeComposerContext(null, identity("ses_1"), "see nothing").parts.length}`);
    }} />
    <MachineChip />
    <Toaster />
    <View testID="main-chat"><ComposerHost sessionId={session()} directory={DIRECTORY} draft={false} /></View>
    {() => sideFolder() ? <View testID="side-chat"><ComposerHost pinned testID="side" sessionId="ses_2" directory={sideFolder() ?? DIRECTORY} draft={false} /></View> : null}
  </View>
));
