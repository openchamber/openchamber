import { computed, untracked } from "nsh";
import type { Accessor } from "nsh";

import type { Row } from "../chat/rows";
import { snapshotOf, spanBetween } from "./row-snapshot";
import type { TranscriptStore } from "./transcript";

type Followed = "session" | "revert" | "busy" | "running" | "sticky" | "sentPrompt" | "scrollRequest" | "list" | "notices";

export type ShownTranscript = Omit<TranscriptStore, Followed | "rows"> & {
  [Field in Followed]: Accessor<ReturnType<TranscriptStore[Field]>>;
} & { rows: Accessor<readonly Row[]> };

export function whileShown<T>(shown: Accessor<boolean>, read: () => T): Accessor<T> {
  let last = untracked(read);
  return computed(() => (shown() ? (last = read()) : last));
}

export function keptTranscript(store: TranscriptStore, sessionId: string): ShownTranscript {
  const shown = computed(() => store.session()?.id === sessionId);
  let drawn = untracked(store.list);
  const list = computed(() => {
    if (!shown()) return drawn;
    const rows = store.rows();
    const span = spanBetween(drawn.rows, rows);
    if (span) drawn = snapshotOf(rows, drawn.version, span);
    return drawn;
  });
  const siblings = new Map<string, ReturnType<TranscriptStore["siblingCalls"]>>();
  return {
    ...store,
    siblingCalls(partId) {
      if (shown()) siblings.set(partId, store.siblingCalls(partId));
      return siblings.get(partId) ?? [];
    },
    session: whileShown(shown, store.session),
    revert: whileShown(shown, store.revert),
    busy: whileShown(shown, store.busy),
    running: whileShown(shown, store.running),
    notices: whileShown(shown, store.notices),
    sticky: whileShown(shown, store.sticky),
    sentPrompt: whileShown(shown, store.sentPrompt),
    scrollRequest: whileShown(shown, store.scrollRequest),
    list,
    rows: computed(() => list().rows),
    watchRows(watch) {
      let last: readonly Row[] = untracked(store.rows);
      let away = false;
      return store.watchRows((_previous, next, quiet) => {
        if (untracked(store.session)?.id !== sessionId) {
          away = true;
          return;
        }
        watch(last, next, quiet || away);
        last = next;
        away = false;
      });
    },
  };
}
