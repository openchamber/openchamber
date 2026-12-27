import { cleanup, computed, effect, signal, untracked } from "nsh";
import { Data } from "openchamber-native";

import { btwForms, panelForms } from "../../sources/native-signals";
import { createTranscriptStore, type TranscriptStore } from "../../stores/transcript";
import { btwTranscriptSource } from "./btw-state";

type Claim = { sessionId: string };
const claimsOf = { btw: signal<readonly Claim[]>([]), panel: signal<readonly Claim[]>([]) };

export function claimSideSession(inPanel: boolean, sessionId: string): () => boolean {
  const claims = inPanel ? claimsOf.panel : claimsOf.btw;
  const claim: Claim = { sessionId };
  claims.update((held) => [...held, claim]);
  Data.followSide(inPanel, sessionId);
  cleanup(() => {
    const held = untracked(claims);
    const rest = held.filter((entry) => entry !== claim);
    if (held.at(-1) === claim) {
      const next = rest.at(-1);
      if (next) Data.followSide(inPanel, next.sessionId);
      else queueMicrotask(() => {
        if (untracked(claims).length === 0) Data.closeSide(inPanel);
      });
    }
    claims.set(rest);
  });
  return computed(() => claims().at(-1) === claim);
}

export function createSideTranscript(inPanel: boolean, sessionId: string, boundaryMessageID: string | null, dropNotices: boolean): TranscriptStore {
  const source = btwTranscriptSource(inPanel, boundaryMessageID, dropNotices);
  const store = createTranscriptStore({
    ...source,
    open: () => {
      const shell = source.open();
      if (shell.id !== sessionId) throw new Error("Waiting for the followed session");
      return shell;
    },
  });
  const revisions = inPanel ? panelForms : btwForms;
  let openedAt: number | null = null;
  const attempt = computed(() => {
    const revision = revisions();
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
