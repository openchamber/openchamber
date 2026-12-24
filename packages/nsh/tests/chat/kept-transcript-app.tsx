import "../../src/host/install";

import { host, mount, signal, Text, View } from "nsh";
import type { MessageShell, SessionShell } from "openchamber-native";

import type { Row } from "../../src/chat/rows";
import { fixtureSource } from "../../src/sources/transcript-source";
import { keptTranscript } from "../../src/stores/kept-transcript";
import { createTranscriptStore } from "../../src/stores/transcript";
import { Button } from "../../src/ui/button";

const recorded = fixtureSource({ dir: String(host.params.fixtures) });
const shell = recorded.open();
const work = recorded.messages();
const prompt = work.find((message) => message.role === "user");
if (!prompt) throw new Error("the fixture has no prompt");

const chats = new Map<string, MessageShell[]>([["a", work]]);
for (const id of ["b", "c", "d", "e"]) chats.set(id, [{ ...prompt, id: `msg_${id}` }]);
let asked = "a";
const session = (id: string): SessionShell => ({ ...shell, id, revert: undefined });

const store = createTranscriptStore({
  ...recorded,
  open: () => session(asked),
  messages: () => chats.get(asked) ?? [],
  promptTexts: () => [],
});
store.open();
const kept = keptTranscript(store, "a");
const first = kept.rows();
const foldable = (rows: readonly Row[]) => rows.find((row) => row.kind === "fold");
const sameRows = (one: readonly Row[], other: readonly Row[]) => one.length === other.length && one.every((row, at) => row === other[at]);
const folded = (rows: readonly Row[]) => { const row = foldable(rows); return row?.kind === "fold" ? row.open : undefined; };
const report = signal("");
const go = (id: string) => {
  asked = id;
  store.open();
  report.set(`open ${id}: same ${sameRows(kept.rows(), first)}, shown ${sameRows(kept.rows(), store.rows())}`);
};

mount(() => (
  <View class="flex-1 bg-background">
    {["a", "b", "c", "d", "e"].map((id) => <Button testID={`go-${id}`} label={`Go ${id}`} onPress={() => go(id)} />)}
    <Button testID="fold" label="Fold" onPress={() => { const row = foldable(store.rows()); if (row) store.toggle(row); }} />
    <Button testID="grow" label="Grow" onPress={() => { chats.set("a", [...work, { ...prompt, id: "msg_zzz", created: prompt.created + 1e9 }]); }} />
    <Text>{report()}</Text>
    <Text>{`kept ${kept.session()?.id} ${kept.rows().length - first.length}`}</Text>
    <Text>{`fold ${folded(kept.rows())}`}</Text>
  </View>
));
