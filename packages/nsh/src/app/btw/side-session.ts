import { cleanup, computed, effect, signal, untracked } from "nsh";
import { Data } from "openchamber-native";

import { sideForms as sideRevision } from "../../sources/native-signals";
import { createTranscriptStore, type TranscriptStore } from "../../stores/transcript";
import { btwTranscriptSource } from "./btw-state";

type Claim = { sessionId: string };
const claims = signal<readonly Claim[]>([]);

const closeUnclaimed = () => {
  if (untracked(claims).length === 0) Data.closeSide();
};

export function claimSideSession(sessionId: string): () => boolean {
  const claim: Claim = { sessionId };
  claims.update((held) => [...held, claim]);
  Data.followSide(sessionId);
  cleanup(() => {
    const held = untracked(claims);
    const rest = held.filter((entry) => entry !== claim);
    if (held.at(-1) === claim) {
      const next = rest.at(-1);
      if (next) Data.followSide(next.sessionId);
      else queueMicrotask(closeUnclaimed);
    }
    claims.set(rest);
  });
  return computed(() => claims().at(-1) === claim);
}

export function createSideTranscript(sessionId: string, boundaryMessageID: string | null, dropNotices: boolean): TranscriptStore {
  const source = btwTranscriptSource(boundaryMessageID, dropNotices);
  const store = createTranscriptStore({
    ...source,
    open: () => {
      const shell = source.open();
      if (shell.id !== sessionId) throw new Error("Waiting for the followed session");
      return shell;
    },
  });
  let openedAt: number | null = null;
  const attempt = computed(() => {
    const revision = sideRevision();
    return openedAt ?? revision;
  });
  effect(() => {
    const revision = attempt();
    untracked(() => {
      try {
        store.load();
        openedAt = revision;
      } catch (error) {
        console.warn("[side-session] the transcript did not open", error);
      }
    });
  });
  cleanup(() => store.dispose());
  return store;
}
