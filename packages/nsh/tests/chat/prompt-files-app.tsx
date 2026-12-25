import "../../src/host/install";

import { host, mount, signal, View, windowSize } from "nsh";
import type { ScrollRef } from "nsh";

import { PromptFiles } from "../../src/chat/PromptFiles";
import { createPromptFilePreview } from "../../src/chat/prompt-file-preview";
import { createPromptLinkChips } from "../../src/chat/prompt-link-chips";
import { Transcript } from "../../src/chat/Transcript";
import { UserRow } from "../../src/chat/TranscriptRows";
import { fixtureSource } from "../../src/sources/transcript-source";
import { createTranscriptStore } from "../../src/stores/transcript";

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

const users = store.rows().flatMap((row) => (row.kind === "user" ? [row] : []));
const cell = signal(users[0]);

function Chat() {
  return <Transcript store={store} testID="chat" hidden={() => windowSize().width < 1000} rowClass="" />;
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

mount(() => <View class="flex-1 bg-background">{host.params.cell ? <Cell /> : host.params.chat ? <Chat /> : <Prompts />}</View>);
