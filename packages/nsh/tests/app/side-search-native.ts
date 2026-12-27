import "../../src/host/install";

import { host, signal } from "nsh";
import { Data, Transcript, type MessageShell, type OpenTranscript, type TranscriptChange } from "openchamber-native";

import { probe } from "../../harness/probe";
import { fixtureSource } from "../../src/sources/transcript-source";

const recorded = fixtureSource({ dir: String(host.params.fixtures) });
export const shell = recorded.open();
export const messages: readonly MessageShell[] = recorded.messages();
const loadedFrom = messages.findLastIndex((message) => message.role === "user");

let shown = messages.slice(loadedFrom);
let deliver: ((changes: TranscriptChange[]) => void) | null = null;
const history = signal({ ...(await Data.sideHistory(true))(), session: shell.id, loaded: true, hasOlder: true } satisfies OpenTranscript);

Object.assign(Transcript, {
  openSide: () => shell,
  sideMessages: () => shown,
  subscribeSide: (_inPanel: boolean, listener: (changes: TranscriptChange[]) => void) => {
    deliver = listener;
    return () => undefined;
  },
});
Object.assign(Data, {
  sideHistory: async () => history,
  loadOlderSide: async (_inPanel: boolean, session: string) => {
    probe(`older:${session}`)();
    history.set({ ...history(), loadingOlder: true });
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    shown = [...messages];
    deliver?.([{ kind: "prepend", messages: shown }]);
    history.set({ ...history(), hasOlder: false, loadingOlder: false });
  },
});
