import type { Accessor } from "nsh";
import { Data } from "openchamber-native";
import type { Sessions, TranscriptState } from "openchamber-native";

import type { SessionListStore } from "./sessions";

export function createLiveSessionsStore(sessions: Accessor<Sessions>, transcript: Accessor<TranscriptState>): SessionListStore {
  return {
    sessions: () => sessions().items,
    current: () => transcript().session || null,
    select: (id) => {
      if (transcript().session !== id) Data.openSession(id);
    },
  };
}
