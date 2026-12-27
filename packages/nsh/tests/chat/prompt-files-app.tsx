import "../../src/host/install";

import { host, mount, signal, Text, View, windowSize } from "nsh";
import type { ScrollRef } from "nsh";
import { Transcript as NativeTranscript } from "openchamber-native";

import { createContextPart, type ContextPartPayload } from "@/lib/messages/contextParts";
import type { TextPart } from "@/lib/opencode/model";
import { githubLikeDescriptor } from "@/lib/source-control/providers/descriptor.fixture";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { PromptFiles } from "../../src/chat/PromptFiles";
import { createPromptFilePreview } from "../../src/chat/prompt-file-preview";
import { createPromptLinkChips } from "../../src/chat/prompt-link-chips";
import { Transcript } from "../../src/chat/Transcript";
import { UserRow } from "../../src/chat/TranscriptRows";
import { fixtureSource } from "../../src/sources/transcript-source";
import { createTranscriptStore } from "../../src/stores/transcript";
import { MobileAppScope } from "../../src/ui/mobile-app-scope";
import { mobileScopeActions } from "../../src/ui/mobile-app-scope.states";

const github = githubLikeDescriptor();
useSourceControlProviderRegistry.setState({ status: "ready", holdsList: true, ordered: [github], byId: new Map([[github.id, github]]) });

const store = createTranscriptStore(fixtureSource({ dir: "tests/fixtures/transcript-files" }));
store.open();

function Prompts() {
  const preview = createPromptFilePreview(() => "/project");
  const chipsOf = createPromptLinkChips(() => "/project", preview.open);
  return (
    <View testID="column" style={{ width: 720 }}>
      {store.rows().flatMap((row) => row.kind === "user"
        ? [<UserRow row={() => row} onOpenFile={preview.open} contexts={() => []} linkChips={() => chipsOf([], () => "", () => row.files)} />]
        : [])}
      {preview.view()}
    </View>
  );
}

useProjectsStore.setState({ projects: [{ id: "p1", path: "/project", label: "Project" }], activeProjectId: "p1" });

const users = store.rows().flatMap((row) => (row.kind === "user" ? [row] : []));
const cell = signal(users[0]);

const LINKED: ContextPartPayload[] = [
  { kind: "repository-issue", provider: "github", number: 11, title: "Align the header", url: "https://github.com/acme/app/issues/11" },
  { kind: "tracker-item", provider: "linear", identifier: "APP-42", title: "Fix the footer", url: "https://linear.app/acme/issue/APP-42" },
  { kind: "guest-issue", providerId: "demo", id: "DEMO-12", title: "Guest report", url: "https://tasks.example.com/DEMO-12" },
];
const linked = LINKED.map((payload, at) => {
  const part: TextPart = { ...createContextPart(payload), type: "text", id: `c${at}`, sessionID: "s", messageID: "m" };
  return { part, payload };
});

function Linked() {
  const chipsOf = createPromptLinkChips(() => "/project");
  const typed = users[2];
  return (
    <View style={{ width: 720 }}>
      <UserRow row={() => users[1]} contexts={() => linked} linkChips={() => chipsOf(linked, () => "", () => users[1].files)} />
      <UserRow row={() => typed} contexts={() => linked} linkChips={() => chipsOf(linked, () => `See ${LINKED[0].kind === "repository-issue" ? LINKED[0].url : ""}`, () => typed.files)} />
    </View>
  );
}

const boardOpened = signal(0);

function Phone() {
  return (
    <MobileAppScope actions={mobileScopeActions({ openSourceBoard: () => boardOpened.update((count) => count + 1) })}>
      <Text testID={`board-opened-${boardOpened()}`}>{`Board opened ${boardOpened()}`}</Text>
      <Linked />
    </MobileAppScope>
  );
}

function Chat() {
  return (
    <View class="flex-1">
      <View testID="reply" onPress={() => {
        store.follow();
        NativeTranscript.startStream("tests/fixtures/transcript-small", 4);
      }} style={{ width: 20, height: 20 }} />
      <Transcript store={store} testID="chat" hidden={() => windowSize().width < 1000} rowClass="" />
    </View>
  );
}

function Cell() {
  let scroller: ScrollRef | undefined;
  return (
    <View style={{ width: 300 }}>
      <View testID="refresh" onPress={() => cell.update((row) => ({ ...row }))} style={{ width: 20, height: 20 }} />
      <View testID="sideways" onPress={() => scroller?.scrollTo({ x: 200, animated: false })} style={{ width: 20, height: 20 }} />
      <View testID="recycle" onPress={() => cell.set({ ...users[0], messageId: "other" })} style={{ width: 20, height: 20 }} />
      <PromptFiles testID="cell" messageId={cell().messageId} files={cell().files} alone ref={(ref) => { scroller = ref; }} />
    </View>
  );
}

mount(() => <View class="flex-1 bg-background">{host.params.cell ? <Cell /> : host.params.phone ? <Phone /> : host.params.linked ? <Linked /> : host.params.chat ? <Chat /> : <Prompts />}</View>);
