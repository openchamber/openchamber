import { effect, signal, untracked, type Accessor, type Signal } from "nsh";

const CREATING_ROW_DELAY_MS = 300;

const pending = signal<ReadonlySet<string>>(new Set());
const creating = signal<ReadonlySet<string>>(new Set());

function hold(sessions: Signal<ReadonlySet<string>>, sessionId: string): () => void {
  sessions.set(new Set(untracked(sessions)).add(sessionId));
  return () => {
    const next = new Set(untracked(sessions));
    if (next.delete(sessionId)) sessions.set(next);
  };
}

export const isFirstSendPending = (sessionId: string): boolean => pending().has(sessionId);
export const isSessionBeingCreated = (sessionId: string): boolean => creating().has(sessionId);

export const holdFirstSend = (sessionId: string) => hold(pending, sessionId);
export const holdSessionCreation = (sessionId: string) => hold(creating, sessionId);

let caretOwner: string | number | null = null;

export const keptCaretOwner = () => caretOwner;
export const keepCaretIn = (sessionOrDraftId: string | number | null) => { caretOwner = sessionOrDraftId; };

export function creatingRowShown(waiting: Accessor<boolean>): Accessor<boolean> {
  const shown = signal(false);
  effect(() => {
    if (!waiting()) return;
    const timer = setTimeout(() => shown.set(true), CREATING_ROW_DELAY_MS);
    return () => {
      clearTimeout(timer);
      shown.set(false);
    };
  });
  return () => waiting() && shown();
}
