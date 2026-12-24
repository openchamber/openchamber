import { computed, context, effect, reduceMotion, signal, untracked } from "nsh";
import type { Accessor, ViewRef } from "nsh";

import { useSessionUIStore, type NewSessionDraftState } from "@/sync/session-ui-store";

import { select } from "../../state/bind";

export const DRAFT_EXIT_MS = 120;
export const COMPOSER_MOVE_MS = 180;

type Place = { x: number; y: number };
type Departure = Place & { rise: number };

const RESTING_EDITOR_TOP = 112;
type SessionUI = { newSessionDraft: NewSessionDraftState; materializedDraftSessionId: string | null };

export const submittedSession = (state: SessionUI) => (state.newSessionDraft.open ? null : state.materializedDraftSessionId);

export function selectShownDraft(): Accessor<NewSessionDraftState> {
  let shown: NewSessionDraftState | null = null;
  return select(useSessionUIStore, (state) => {
    if (submittedSession(state) !== null && shown?.open) return shown;
    shown = state.newSessionDraft;
    return shown;
  });
}

export const ComposerEditorNode = context<(node: ViewRef | null) => void>(() => undefined);

let draftEditor: ViewRef | null = null;
let draftColumn: ViewRef | null = null;
let departure: { sessionId: string; from: Departure } | null = null;

export function trackDraftEditor(node: ViewRef | null): void {
  draftEditor = node;
}

export function trackDraftColumn(node: ViewRef | null): void {
  draftColumn = node;
}

export function takeDeparture(sessionId: string | null): Departure | null {
  const left = departure;
  departure = null;
  return left && left.sessionId === sessionId ? left.from : null;
}

export function createDraftExit(options: { openedSession: Accessor<string | null>; glides: () => boolean }) {
  const submitted = select(useSessionUIStore, submittedSession);
  const faded = signal<string | null>(null);
  const exiting = computed(() => {
    const sessionId = submitted();
    return sessionId !== null && (faded() !== sessionId || options.openedSession() !== sessionId);
  });
  effect(() => {
    const sessionId = submitted();
    if (sessionId === null || untracked(faded) === sessionId) return;
    let current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const leave = async () => {
      const [box, column] = options.glides() && !untracked(reduceMotion)
        ? await Promise.all([draftEditor?.measure(), draftColumn?.measure()]) : [];
      if (!current) return;
      departure = box && column
        ? { sessionId, from: { ...box.pagePosition, rise: box.pagePosition.y - (column.pagePosition.y + column.bounds.size.height - RESTING_EDITOR_TOP) } }
        : null;
      faded.set(sessionId);
    };
    const frame = requestAnimationFrame(() => { timer = setTimeout(leave, DRAFT_EXIT_MS); });
    return () => {
      current = false;
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  });
  effect(() => {
    const sessionId = submitted();
    if (sessionId === null || exiting()) return;
    untracked(() => useSessionUIStore.getState().clearMaterializedDraftSession(sessionId));
  });
  return { exiting };
}
