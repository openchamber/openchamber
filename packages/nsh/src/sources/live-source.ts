import { Data, Transcript } from "openchamber-native";

import type { TranscriptSource } from "./transcript-source";

export function liveSource(): TranscriptSource {
  return {
    open: () => Transcript.openLive(),
    messages: () => Transcript.messages(),
    subscribe: (listener) => Transcript.subscribe(listener),
    send: (session, text) => Data.prompt(session, text),
  };
}
