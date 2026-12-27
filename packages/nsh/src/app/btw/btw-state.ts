import type { Accessor } from "nsh";
import { computed } from "nsh";
import { Transcript as NativeTranscript } from "openchamber-native";

import { getBtwBoundaryMessageID, getBtwSessionID, wasPromotedBtwSession } from "@/lib/sessionBtwMetadata";
import { useBtwStore } from "@/stores/useBtwStore";

import { sessionOfNativeRow } from "../../ported/components/session/sidebar/nativeSidebarLists";
import { select } from "../../state/bind";
import type { TranscriptSource } from "../../sources/transcript-source";
import type { BtwPanelState } from "../../ui/btw-panel";
import type { ListedSession } from "../chat/chat-data";
import { createBtwTail } from "./btw-tail";

/** React's `btwPendingComposerKey`: the composer draft a /btw question is written in before its fork exists. */
export const btwPendingComposerKey = (parentSessionId: string): string => `btw-pending:${parentSessionId}`;

/** React's `btwHoldsDock`: the panel takes the dock over the composer unless it is collapsed while the parent asks something. */
export const btwHoldsDock = (panel: BtwPanelState, parentHasRequest: boolean): boolean => {
  const shown = Boolean((panel.btwSessionId && panel.btwDirectory) || panel.creating || panel.pending);
  return shown && !(panel.collapsed && parentHasRequest);
};

let activeBtwComposers = 0;

/** React's `hasActiveBtwComposer`: a composer shows the /btw composer, so shortcuts that act on the main composer's model stand down. */
export const hasActiveBtwComposer = (): boolean => activeBtwComposers > 0;

/** Counts a composer while it shows the /btw composer; the returned function takes it back. */
export const holdActiveBtwComposer = (): (() => void) => {
  activeBtwComposers += 1;
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    activeBtwComposers -= 1;
  };
};

/** A fork the composer just started, shown until the session list holds both its parent's link and the fork itself. */
export type StartedFork = { parentSessionId: string; id: string; directory: string; boundaryMessageID: string | null };

const startedForks = new Map<string, StartedFork>();

export const noteStartedFork = (fork: StartedFork) => startedForks.set(fork.parentSessionId, fork);
export const forgetStartedFork = (parentSessionId: string) => startedForks.delete(parentSessionId);

const samePanel = (a: BtwPanelState, b: BtwPanelState) =>
  a.parentPromoted === b.parentPromoted && a.btwSessionId === b.btwSessionId && a.btwDirectory === b.btwDirectory
  && a.boundaryMessageID === b.boundaryMessageID && a.collapsed === b.collapsed && a.creating === b.creating && a.pending === b.pending;

const NO_PANEL: BtwPanelState = {
  parentPromoted: false, btwSessionId: null, btwDirectory: null, boundaryMessageID: null, collapsed: false, creating: false, pending: false,
};

/**
 * React's useBtwPanelState on the native session list: the parent's link to its fork and whether it
 * was promoted from its metadata, the fork's boundary and directory from the fork's row, the panel's
 * own flags from useBtwStore. A fork exists while the list holds its row; the fork the composer just
 * started counts until the list catches up (React inserts it into its directory store for the same
 * gap: forks publish no `session.created`).
 */
export function createBtwPanelState(
  parentSessionId: Accessor<string | null>,
  directory: Accessor<string>,
  rows: Accessor<readonly ListedSession[]>,
): Accessor<BtwPanelState> {
  const byParent = select(useBtwStore, (state) => state.byParent);
  let previous = NO_PANEL;
  return computed(() => {
    const parentId = parentSessionId();
    const next = parentId ? readPanel(parentId, directory(), rows(), byParent()[parentId]) : NO_PANEL;
    if (samePanel(previous, next)) return previous;
    previous = next;
    return next;
  });
}

function readPanel(
  parentId: string,
  directory: string,
  rows: readonly ListedSession[],
  ui: ReturnType<typeof useBtwStore.getState>["byParent"][string] | undefined,
): BtwPanelState {
  const sessionOf = (id: string | null) => {
    const row = id ? rows.find((item) => item.id === id) : undefined;
    return row ? sessionOfNativeRow(row, directory) : undefined;
  };
  const parent = sessionOf(parentId);
  const started = startedForks.get(parentId);
  const linked = getBtwSessionID(parent);
  const candidate = started?.id ?? linked;
  const fork = sessionOf(candidate);
  if (started && linked === started.id && fork) forgetStartedFork(parentId);
  const btwSessionId = candidate && (fork || started) && !ui?.destroying ? candidate : null;
  const startedBoundary = started?.id === candidate ? started.boundaryMessageID : null;
  return {
    parentPromoted: wasPromotedBtwSession(parent),
    btwSessionId,
    btwDirectory: btwSessionId ? fork?.directory || started?.directory || directory || null : null,
    boundaryMessageID: btwSessionId ? (fork ? getBtwBoundaryMessageID(fork) : null) ?? startedBoundary : null,
    collapsed: Boolean(ui?.collapsed),
    creating: Boolean(ui?.creating),
    pending: Boolean(ui?.pending),
  };
}

/** The side session's transcript, without what `createBtwTail` leaves out. */
export function btwTranscriptSource(inPanel: boolean, boundaryMessageID: string | null, dropNotices: boolean): TranscriptSource {
  const { tail, keep } = createBtwTail(boundaryMessageID, dropNotices);
  return {
    open: () => {
      const shell = NativeTranscript.openSide(inPanel);
      NativeTranscript.refreshKept();
      return shell;
    },
    messages: () => tail(NativeTranscript.sideMessages(inPanel)),
    busy: () => NativeTranscript.sideBusy(inPanel),
    subscribe: (listener) => NativeTranscript.subscribeSide(inPanel, (changes) => {
      const kept = changes.flatMap((change) => {
        const next = keep(change);
        return next ? [next] : [];
      });
      if (kept.length > 0) listener(kept);
    }),
    send: () => Promise.reject(new Error("The btw composer sends into the fork itself")),
  };
}
