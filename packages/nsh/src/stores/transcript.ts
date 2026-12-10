import { batch, signal } from "nsh";
import type { ReadonlyListSource } from "nsh";
import type { MessageShell, SessionShell, TranscriptChange } from "openchamber-native";

import { reuseRows, splitTurns, turnRows, type Row, type Turn } from "../chat/rows";
import type { TranscriptMessage, TranscriptSource } from "../sources/transcript-source";

export type TranscriptStore = ReturnType<typeof createTranscriptStore>;

type Span = readonly [at: number, removed: number, inserted: number];

export type RowSnapshot = ReadonlyListSource<Row> & { readonly rows: readonly Row[]; readonly version: number };

let versions = 0;

function snapshotOf(rows: readonly Row[], previous: number | null, span: Span | null): RowSnapshot {
  return {
    rows,
    version: (versions += 1),
    length: rows.length,
    at: (index) => rows[index],
    spliceFrom: (prior) => (span !== null && previous !== null && "version" in prior && prior.version === previous ? span : undefined),
  };
}

const sameNumbers = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((value, at) => value === b[at]);

export function createTranscriptStore(source: TranscriptSource) {
  const session = signal<SessionShell | null>(null);
  const busy = signal(false);
  const open = signal<ReadonlySet<string>>(new Set());
  const rows = signal<Row[]>([]);
  const list = signal<RowSnapshot>(snapshotOf([], null, null));
  const sticky = signal<number[]>([]);
  const sentPrompt = signal<string | null>(null);
  const selection = signal("");
  const scrollRequest = signal<{ index: number } | { end: true } | null>(null);

  let messages: MessageShell[] = [];
  let index = new Map<string, number>();
  let turns: Turn[] = [];
  let turnAt = new Map<string, number>();
  let turnOf = new Map<string, string>();
  let starts: number[] = [];
  const cache = new Map<string, Row[]>();
  let awaitingPrompt = false;

  const reindex = () => {
    index = new Map(messages.map((message, at) => [message.id, at]));
  };

  const indexTurns = () => {
    turns = splitTurns(messages);
    turnAt = new Map(turns.map((turn, at) => [turn.id, at]));
    turnOf = new Map();
    for (const turn of turns) {
      if (turn.user) turnOf.set(turn.user.id, turn.id);
      for (const message of turn.assistant) turnOf.set(message.id, turn.id);
    }
  };

  const rowsOf = (turn: Turn, dirty: boolean, last: string | undefined) => {
    const cached = cache.get(turn.id);
    if (cached && !dirty) return cached;
    const fresh = reuseRows(cached ?? [], turnRows(turn, { open: open() }, busy() && turn.id === last));
    cache.set(turn.id, fresh);
    return fresh;
  };

  const publish = (next: Row[], span: Span | null) => {
    const heads: number[] = [];
    for (let at = 0; at < turns.length; at += 1) if (turns[at].user) heads.push(starts[at]);
    batch(() => {
      list.set(snapshotOf(next, list().version, span));
      rows.set(next);
      if (!sameNumbers(heads, sticky())) sticky.set(heads);
    });
  };

  const rebuildAll = (regrouped = false) => {
    indexTurns();
    const last = turns.at(-1)?.id;
    const next: Row[] = [];
    starts = [];
    for (const turn of turns) {
      starts.push(next.length);
      for (const row of rowsOf(turn, regrouped, last)) next.push(row);
    }
    publish(next, null);
  };

  const refresh = (dirty: ReadonlySet<string>) => {
    let from = Infinity;
    for (const id of dirty) {
      const at = turnAt.get(id);
      if (at !== undefined && at < from) from = at;
    }
    if (from === Infinity) return;
    const old = rows();
    const last = turns.at(-1)?.id;
    const head = from < starts.length ? starts[from] : old.length;
    const next = old.slice(0, head);
    starts.length = Math.min(starts.length, from);
    for (let at = from; at < turns.length; at += 1) {
      const turn = turns[at];
      starts.push(next.length);
      for (const row of rowsOf(turn, dirty.has(turn.id), last)) next.push(row);
    }
    let same = head;
    const shorter = Math.min(old.length, next.length);
    while (same < shorter && old[same] === next[same]) same += 1;
    if (same === old.length && same === next.length) return;
    let tail = 0;
    while (tail < shorter - same && old[old.length - 1 - tail] === next[next.length - 1 - tail]) tail += 1;
    publish(next, [same, old.length - same - tail, next.length - same - tail]);
  };

  const placeMessage = (message: MessageShell): string | undefined => {
    const at = index.get(message.id);
    if (at !== undefined) {
      messages[at] = message;
      const turnId = turnOf.get(message.id);
      const turn = turnId === undefined ? undefined : turns[turnAt.get(turnId) ?? -1];
      if (!turn) return undefined;
      if (turn.user?.id === message.id) turn.user = message;
      else turn.assistant = turn.assistant.map((existing) => (existing.id === message.id ? message : existing));
      return turn.id;
    }
    index.set(message.id, messages.length);
    messages.push(message);
    if (message.role === "user") {
      const turn: Turn = { id: message.id, user: message, assistant: [] };
      turnAt.set(turn.id, turns.length);
      turns.push(turn);
      turnOf.set(message.id, turn.id);
      return turn.id;
    }
    if (message.role !== "assistant") return undefined;
    let turn = turns.at(-1);
    if (!turn) {
      turn = { id: `head:${message.id}`, user: null, assistant: [] };
      turnAt.set(turn.id, turns.length);
      turns.push(turn);
    }
    turn.assistant.push(message);
    turnOf.set(message.id, turn.id);
    return turn.id;
  };

  const apply = (changes: TranscriptChange[]) => {
    const dirty = new Set<string>();
    let whole = false;
    let sent: string | null = null;
    const touch = (turnId: string | undefined) => {
      if (turnId !== undefined) dirty.add(turnId);
    };
    for (const change of changes) {
      if (change.kind === "replace" && change.messages) {
        const previous = new Set(messages.map((message) => message.id));
        messages = [...change.messages];
        reindex();
        cache.clear();
        if (awaitingPrompt) {
          const prompt = messages.find((message) => message.role === "user" && !previous.has(message.id));
          if (prompt) {
            awaitingPrompt = false;
            sent = prompt.id;
          }
        }
        dirty.clear();
        whole = false;
        rebuildAll();
      } else if (change.kind === "message" && change.message) {
        const fresh = !index.has(change.message.id);
        touch(placeMessage(change.message));
        if (fresh && change.message.role === "user" && awaitingPrompt) {
          awaitingPrompt = false;
          sent = change.message.id;
        }
      } else if (change.kind === "part" && change.part) {
        const part = change.part;
        const at = index.get(part.messageId);
        if (at === undefined) continue;
        const message = messages[at];
        const parts = message.parts.some((existing) => existing.id === part.id)
          ? message.parts.map((existing) => (existing.id === part.id ? part : existing))
          : [...message.parts, part];
        touch(placeMessage({ ...message, parts }));
      } else if (change.kind === "removed" && change.message) {
        const removed = change.message.id;
        const turnId = turnOf.get(removed);
        if (turnId !== undefined) cache.delete(turnId);
        if (!index.has(removed)) continue;
        messages = messages.filter((message) => message.id !== removed);
        reindex();
        whole = true;
      } else if (change.kind === "busy") {
        busy.set(change.busy === true);
        touch(turns.at(-1)?.id);
      }
    }
    if (whole) rebuildAll(true);
    else if (dirty.size > 0) refresh(dirty);
    if (sent) sentPrompt.set(sent);
  };

  let stop: (() => void) | null = null;

  const openSnapshot = (initiallyOpen: Iterable<string> = []) => {
    session.set(source.open());
    messages = [...source.messages()];
    reindex();
    cache.clear();
    busy.set(false);
    open.set(new Set(initiallyOpen));
    rebuildAll();
  };

  const followChanges = () => {
    stop?.();
    stop = source.subscribe(apply);
  };

  return {
    session,
    busy,
    rows,
    list,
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
      refresh(new Set([row.turnId]));
    },
    openTurn(turnId: string) {
      const next = new Set(open());
      const turn = turns[turnAt.get(turnId) ?? -1];
      if (!turn) return;
      next.add(`fold:${turnId}`);
      for (const row of turnRows(turn, { open: next }, false)) {
        if (row.kind === "group") next.add(row.key);
      }
      for (const row of turnRows(turn, { open: next }, false)) {
        if (row.kind === "reasoning" || (row.kind === "tool" && row.expandable)) next.add(row.key);
      }
      open.set(next);
      refresh(new Set([turnId]));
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
