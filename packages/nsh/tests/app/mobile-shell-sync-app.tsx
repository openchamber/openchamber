import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { useSessionUIStore } from "@/sync/session-ui-store";

import { reselectSession, syncOpenSession } from "../../src/app/mobile-shell/session-sync";

function App() {
  const log = signal<string[]>([]);
  const note = (line: string) => log.update((lines) => [...lines, line]);
  const transcript = signal({ session: "A", revision: 0 });

  useSessionUIStore.setState({
    currentSessionId: null,
    newSessionDraft: { open: false },
    openNewSessionDraft: () => useSessionUIStore.setState({ currentSessionId: null, newSessionDraft: { open: true } }),
    closeNewSessionDraft: () => useSessionUIStore.setState({ newSessionDraft: { open: false } }),
    setCurrentSession: async (id: string | null) => {
      note(`select:${String(id)}`);
      useSessionUIStore.setState({ currentSessionId: id, newSessionDraft: { open: false } });
    },
  });

  syncOpenSession({
    nativeSession: () => transcript().session || null,
    nativeDirectory: () => "/work/alpha",
    openNative: (id) => {
      if (transcript().session === id) return;
      note(`native:${id}`);
      transcript.set({ session: id, revision: 0 });
    },
  });

  const draftOpen = signal("");
  const readDraft = () => `draft:${useSessionUIStore.getState().newSessionDraft?.open ? "open" : "closed"}`;
  draftOpen.set(readDraft());
  useSessionUIStore.subscribe(() => draftOpen.set(readDraft()));

  return (
    <View class="h-[400px] w-[390px]">
      <Text>{`log:${log().join("|")}`}</Text>
      <Text>{draftOpen()}</Text>
      <View testID="open-draft" role="button" accessibilityLabel="open-draft" onPress={() => useSessionUIStore.getState().openNewSessionDraft()}><Text>open-draft</Text></View>
      <View testID="tick" role="button" accessibilityLabel="tick" onPress={() => transcript.update((value) => ({ ...value, revision: value.revision + 1 }))}><Text>tick</Text></View>
      <View testID="again" role="button" accessibilityLabel="again" onPress={() => reselectSession(transcript().session, "/work/alpha")}><Text>again</Text></View>
      <View testID="release" role="button" accessibilityLabel="release" onPress={() => useSessionUIStore.setState({ currentSessionId: null })}><Text>release</Text></View>
      <View testID="native-b" role="button" accessibilityLabel="native-b" onPress={() => transcript.set({ session: "B", revision: 0 })}><Text>native-b</Text></View>
    </View>
  );
}

mount(App);
