import { batch, signal } from "nsh";
import type { MessageShell, SessionShell, TranscriptChange } from "openchamber-native";

import { reuseRows, splitTurns, turnRows, type Row, type Turn } from "../chat/rows";
import type { TranscriptMessage, TranscriptSource } from "../sources/transcript-source";

export type TranscriptStore = ReturnType<typeof createTranscriptStore>;

export function createTranscriptStore(source: TranscriptSource) {
  const session = signal<SessionShell | null>(null);
  const busy = signal(false);
  const open = signal<ReadonlySet<string>>(new Set());
  const rows = signal<Row[]>([]);
  const sticky = signal<number[]>([]);
  const sentPrompt = signal<string | null>(null);
  const selection = signal("");
  const scrollRequest = signal<{ index: number } | { end: true } | null>(null);

  let messages: MessageShell[] = [];
  let index = new Map<string, number>();
  let turns: Turn[] = [];
  const cache = new Map<string, Row[]>();
  let awaitingPrompt = false;

  const reindex = () => {
    index = new Map(messages.map((message, at) => [message.id, at]));
  };

  const flatten = () => {
    const flat: Row[] = [];
    const heads: number[] = [];
    const last = turns.at(-1)?.id;
    for (const turn of turns) {
      let turnRowsNow = cache.get(turn.id);
      if (!turnRowsNow) {
        turnRowsNow = reuseRows([], turnRows(turn, { open: open() }, busy() && turn.id === last));
        cache.set(turn.id, turnRowsNow);
      }
      for (const row of turnRowsNow) {
        if (row.kind === "user") heads.push(flat.length);
        flat.push(row);
      }
    }
    batch(() => {
      rows.set(flat);
      sticky.set(heads);
    });
  };

  const rebuild = (dirtyMessages: ReadonlySet<string>, dirtyTurns: ReadonlySet<string> = new Set()) => {
    turns = splitTurns(messages);
    const last = turns.at(-1)?.id;
    const dirty = new Set(dirtyTurns);
    for (const turn of turns) {
      if (turn.user && dirtyMessages.has(turn.user.id)) dirty.add(turn.id);
      if (turn.assistant.some((message) => dirtyMessages.has(message.id))) dirty.add(turn.id);
    }
    for (const turn of turns) {
      if (!dirty.has(turn.id) && cache.has(turn.id)) continue;
      const previous = cache.get(turn.id) ?? [];
      cache.set(turn.id, reuseRows(previous, turnRows(turn, { open: open() }, busy() && turn.id === last)));
    }
    flatten();
  };

  const upsertMessage = (message: MessageShell) => {
    const at = index.get(message.id);
    if (at === undefined) {
      messages = [...messages, message];
      index.set(message.id, messages.length - 1);
    } else {
      messages = messages.map((existing, i) => (i === at ? message : existing));
    }
  };

  const apply = (changes: TranscriptChange[]) => {
    const dirtyMessages = new Set<string>();
    const dirtyTurns = new Set<string>();
    let sent: string | null = null;
    for (const change of changes) {
      if (change.kind === "replace" && change.messages) {
        const previous = new Set(messages.map((message) => message.id));
        messages = change.messages;
        reindex();
        cache.clear();
        if (awaitingPrompt) {
          const prompt = messages.find((message) => message.role === "user" && !previous.has(message.id));
          if (prompt) {
            awaitingPrompt = false;
            sent = prompt.id;
          }
        }
        dirtyMessages.clear();
        dirtyTurns.clear();
        rebuild(new Set());
      } else if (change.kind === "message" && change.message) {
        const fresh = !index.has(change.message.id);
        upsertMessage(change.message);
        if (fresh && change.message.role === "user" && awaitingPrompt) {
          awaitingPrompt = false;
          sent = change.message.id;
        }
        dirtyMessages.add(change.message.id);
      } else if (change.kind === "part" && change.part) {
        const part = change.part;
        const at = index.get(part.messageId);
        if (at === undefined) continue;
        const message = messages[at];
        const parts = message.parts.some((existing) => existing.id === part.id)
          ? message.parts.map((existing) => (existing.id === part.id ? part : existing))
          : [...message.parts, part];
        upsertMessage({ ...message, parts });
        dirtyMessages.add(part.messageId);
      } else if (change.kind === "removed" && change.message) {
        const removed = change.message.id;
        const turn = turns.find((entry) => entry.user?.id === removed || entry.assistant.some((message) => message.id === removed));
        if (turn) {
          dirtyTurns.add(turn.id);
          cache.delete(turn.id);
        }
        messages = messages.filter((message) => message.id !== removed);
        reindex();
      } else if (change.kind === "busy") {
        busy.set(change.busy === true);
        const last = turns.at(-1);
        if (last) dirtyTurns.add(last.id);
      }
    }
    if (dirtyMessages.size > 0 || dirtyTurns.size > 0) rebuild(dirtyMessages, dirtyTurns);
    if (sent) sentPrompt.set(sent);
  };

  let stop: (() => void) | null = null;

  const openSnapshot = (initiallyOpen: Iterable<string> = []) => {
    session.set(source.open());
    messages = source.messages();
    reindex();
    cache.clear();
    busy.set(false);
    open.set(new Set(initiallyOpen));
    rebuild(new Set());
  };

  const followChanges = () => {
    stop?.();
    stop = source.subscribe(apply);
  };

  return {
    session,
    busy,
    rows,
    sticky,
    sentPrompt,
    selection,
    scrollRequest,
    select: (text: string) => selection.set(text),
    scrollToRow: (index: number) => scrollRequest.set({ index }),
    scrollToEnd: () => scrollRequest.set({ end: true }),
    revealMessage(id: string): boolean {
      const at = index.get(id);
      if (at === undefined) return false;
      const message = messages[at];
      const parts = new Set(message.parts.map((part) => part.id));
      const locate = () => rows().findIndex((row) =>
        row.kind === "user" ? row.messageId === id :
        ("partId" in row && parts.has(row.partId)) || row.key === `f:${id}`);
      let row = locate();
      if (row < 0) {
        const turn = turns.find((item) => item.assistant.some((assistant) => assistant.id === id));
        if (!turn) return false;
        this.openTurn(turn.id);
        row = locate();
      }
      if (row < 0) return false;
      scrollRequest.set({ index: row });
      return true;
    },
    isOpen: (key: string) => open().has(key),
    open: openSnapshot,
    follow: followChanges,
    load(initiallyOpen: Iterable<string> = []) {
      openSnapshot(initiallyOpen);
      followChanges();
    },
    toggle(row: Row) {
      const next = new Set(open());
      if (next.has(row.key)) next.delete(row.key);
      else next.add(row.key);
      open.set(next);
      rebuild(new Set(), new Set([row.turnId]));
    },
    openTurn(turnId: string) {
      const next = new Set(open());
      const turn = turns.find((entry) => entry.id === turnId);
      if (!turn) return;
      next.add(`fold:${turnId}`);
      for (const row of turnRows(turn, { open: next }, false)) {
        if (row.kind === "group") next.add(row.key);
      }
      for (const row of turnRows(turn, { open: next }, false)) {
        if (row.kind === "reasoning" || (row.kind === "tool" && row.expandable)) next.add(row.key);
      }
      open.set(next);
      rebuild(new Set(), new Set([turnId]));
    },
    turnIds: () => turns.map((turn) => turn.id),
    send(session: string, message: TranscriptMessage) {
      awaitingPrompt = true;
      return source.send(session, message).catch((error: Error) => {
        awaitingPrompt = false;
        throw error;
      });
    },
    dispose() {
      stop?.();
      stop = null;
    },
  };
}
