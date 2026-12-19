import { cleanup, computed, effect, signal, untracked } from "nsh";
import { Data } from "openchamber-native";

import { createTranscriptStore, type TranscriptStore } from "../../stores/transcript";
import { btwTranscriptSource } from "./btw-state";

const sideRevision = await Data.sideForms();

type Claim = { sessionId: string };
const claims = signal<readonly Claim[]>([]);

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
      else Data.closeSide();
    }
    claims.set(rest);
  });
  return computed(() => claims().at(-1) === claim);
}

export function createSideTranscript(sessionId: string, boundaryMessageID: string | null): TranscriptStore {
  const source = btwTranscriptSource(boundaryMessageID);
  const store = createTranscriptStore({
    ...source,
    open: () => {
      const shell = source.open();
      if (shell.id !== sessionId) throw new Error("Waiting for the followed session");
      return shell;
    },
  });
  let opened = false;
  effect(() => {
    sideRevision();
    if (opened) return;
    untracked(() => {
      try {
        store.load();
        opened = true;
      } catch (error) {
        console.warn("[side-session] the transcript did not open", error);
      }
    });
  });
  cleanup(() => store.dispose());
  return store;
}
