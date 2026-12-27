import { batch, computed, effect, signal, untracked } from "nsh";
import { Transcript as NativeTranscript, type MessageShell, type PartShell, type SessionShell, type TranscriptChange } from "openchamber-native";

import { dropUnreadInboxPrompts, pendingPrompts } from "../chat/pending-prompts";
import { promptSkillNames } from "../chat/prompt-skills";
import { setStagedRevert } from "../chat/staged-reverts";
import { leadSources } from "../chat/lead-blocks";
import { hiddenReplyText, projectLeadChat, sameProjection, sameTurn, type LeadProjection } from "../chat/lead-conversation";
import { findUnreadReply } from "../chat/open-position";
import { carryingTurn, reuseRows, splitTurns, toolPart, turnRows, type Around, type Row, type Turn } from "../chat/rows";
import { finalMessage, isHiddenPrompt, keepShownReports, lastTurn, movesTurnBounds, opensWithSessionPrompt, subagentReports, timelineMessage } from "../chat/turns";
import { runningSubagentRuns, withRunningRuns } from "../chat/running-runs";
import type { SubagentReport } from "../chat/subagent-outcome";
import type { TranscriptMessage, TranscriptSource } from "../sources/transcript-source";
import { leadActivity, leadChatOf, sameLeadChat, type LeadChat } from "../state/lead-chat";
import { sessionStartedAt } from "../state/session-records";
import { dropReplyCommandRows } from "../chat/reply-command-state";
import { createTranscriptSearch } from "./transcript-search";
import { leadInput } from "@/lib/leadConversation";
import type { Message } from "@/lib/opencode/model";
import { findSubagentCancellation } from "@/lib/opencode/subagent-run";
import { isOperatorChildSession } from "@/lib/sessionOperatorChild";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { isSubagentTool } from "@/lib/opencode/tools";
import { useGlobalSessionStatusStore } from "@/sync/global-session-status";
import { KEPT_ROWS, snapshotOf, spanBetween, type RowSnapshot, type Span } from "./row-snapshot";
import { createShownMessages } from "./shown-messages";
import { createExpansion, reasoningSettings } from "./transcript-expansion";
import { followTranscript } from "./transcript-follow";
import { createPartOwners } from "./transcript-part-owners";
import { createPendingPlacement } from "./transcript-pending";
import { createRowPlaces } from "./transcript-places";
import { createTranscriptPrompts } from "./transcript-prompts";
import { createTranscriptQuotes } from "./transcript-quotes";
import { createServerActivity } from "./transcript-server-activity";
import { createTurnEnds } from "./transcript-turn-ends";

export type TranscriptStore = ReturnType<typeof createTranscriptStore>;

const sameNumbers = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((value, at) => value === b[at]);
const sameStrings = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((value, at) => value === b[at]);

// A tool call's input and metadata stay in Rust; the activity summary reads them for file and script tools.
const toolStates = Object.assign((partId: string) => NativeTranscript.toolState(partId), {
  output: (partId: string) => NativeTranscript.copyableToolOutput(partId),
});

export function createTranscriptStore(source: TranscriptSource) {
  const session = signal<SessionShell | null>(null);
  const revert = signal<SessionShell["revert"]>(null);
  const revision = signal(0);
  const busy = signal(false);
  const rows = signal<Row[]>([]);
  const activity = createServerActivity({ session, rows });
  const serverActive = activity.active;
  const running = computed(() => busy() && serverActive() !== false);
  let chat: LeadChat | null = null;
  let projection: LeadProjection | null = null;
  const lead = signal<Omit<LeadProjection, "messages"> | null>(null);
  const hasMessages = signal(false);
  const shown = createShownMessages();
  const waits = signal(false);
  const drawsWork = () => running() && !waits() && !projection?.background;
  const list = signal<RowSnapshot>(snapshotOf([], null, null));
  const sticky = signal<number[]>([]);
  const prompts = signal<readonly string[]>([]);
  const sentPrompt = signal<string | null>(null);
  const selection = signal("");
  const shownPrompts = createTranscriptPrompts(source);

  const rowsWatchers = new Set<(previous: readonly Row[], next: readonly Row[], quiet: boolean) => void>();
  let quiet = false;
  let workedAtOpen = false;
  let messages: MessageShell[] = [];
  let index = new Map<string, number>();
  let turns: Turn[] = [];
  let turnAt = new Map<string, number>();
  let turnOf = new Map<string, string>();
  let starts: number[] = [];
  const cache = new Map<string, Row[]>();
  const left = new Map<string, { rows: Map<string, Row[]>; open: ReadonlySet<string>; closed: ReadonlySet<string>; groupAll: ReadonlySet<string> }>();
  let awaitingPrompt = false;
  let carrying: string | undefined;
  let reports: ReadonlyMap<string, SubagentReport> = new Map();
  const notices = signal<readonly Message[]>([]);
  let runs: readonly MessageShell[] = [];
  let promptsWereOwn = false;
  let unknownChildren: string[] = [];
  const messageOf = (id: string): MessageShell | undefined => messages[index.get(id) ?? -1];
  const partOwners = createPartOwners(() => messages, messageOf);
  const ownerOfPart = partOwners.ownerOf;

  const textPartsOf = (messageId: string): readonly string[] => {
    const at = index.get(messageId);
    if (at === undefined) return [];
    return messages[at].parts.filter((part) => part.kind === "text").map((part) => part.id);
  };

  const search = createTranscriptSearch({
    ownerOfPart,
    textPartsOf: (messageId) => (hiddenReplyText(projection, messageId) === null ? textPartsOf(messageId) : []),
    countMatches: (partId, terms) => NativeTranscript.countMatches(partId, terms, untracked(promptSkillNames)),
  });

  const quotes = createTranscriptQuotes({ revision, textPartsOf, partText: (partId) => NativeTranscript.partText(partId) });

  const turnById = (id: string): Turn | undefined => turns[turnAt.get(id) ?? -1];

  const expansion = createExpansion({
    turnOf: turnById,
    toolStates,
    refresh: (turnIds) => refresh(turnIds),
    refreshQuietly: (turnIds) => {
      quiet = true;
      refresh(turnIds);
      quiet = false;
    },
  });
  const { open, closed, groupAll } = expansion;
  const places = createRowPlaces({
    rows,
    turns: () => turns,
    turnOf: turnById,
    turnIdOfMessage: (messageId) => turnOf.get(messageId),
    messageOf,
    ownerOfPart,
    openTurn: expansion.openTurn,
  });

  const turnEnds = createTurnEnds({ turns: () => turns, turnAt: (turnId) => turnAt.get(turnId), promptsAreOwn: () => promptsAreOwn() });

  const reindex = () => {
    index = new Map(messages.map((message, at) => [message.id, at]));
    hasMessages.set(messages.length > 0);
  };

  const partOf = (part: PartShell) => toolPart(part, toolStates);
  const project = (): boolean => {
    if (!chat) {
      projection = null;
      lead.set(null);
      return false;
    }
    const next = projectLeadChat(messages, chat, sources);
    if (sameProjection(projection, next)) return false;
    const previous = lead();
    if (previous?.background !== next.background || previous.hasHuman !== next.hasHuman) lead.set({ background: next.background, hasHuman: next.hasHuman });
    projection = next;
    return true;
  };
  const reproject = () => { if (chat && project()) rebuildAll(); };
  const sources = leadSources(partOf, () => session()?.directory, reproject);
  const readRuns = () => {
    if (chat) return [];
    const id = untracked(session)?.id;
    return id ? runningSubagentRuns(id, messages, partOf, untracked(serverActive) === false) : [];
  };
  const updateRuns = () => {
    const next = readRuns();
    if (next.length !== runs.length || next.some((run, at) => run !== runs[at])) rebuildAll();
  };

  const indexTurns = () => {
    project();
    reports = subagentReports(messages);
    const noticed = messages.filter((message) => message.role === "notice").map(timelineMessage);
    const known = untracked(notices);
    if (noticed.length !== known.length || noticed.some((notice, at) => notice !== known[at])) notices.set(noticed);
    unknownChildren = [...reports.keys()].filter((id) => sessionStartedAt(id) === undefined);
    runs = readRuns();
    const drawn = projection?.messages ?? messages;
    const shown = reports.size === 0 ? drawn : keepShownReports(drawn, partOf, sessionStartedAt);
    turns = splitTurns(withRunningRuns(dropReplyCommandRows(shown), runs));
    turnAt = new Map(turns.map((turn, at) => [turn.id, at]));
    turnOf = new Map();
    for (const turn of turns) {
      if (turn.user) turnOf.set(turn.user.id, turn.id);
      for (const message of turn.assistant) turnOf.set(message.id, turn.id);
      for (const notice of [turn.opening, turn.shell, turn.loose, ...(turn.waiting ?? []), ...(turn.inSteps ?? []).map((step) => step.notice)]) {
        if (notice) turnOf.set(notice.id, turn.id);
      }
    }
  };

  const runningReply = () => {
    if (!running()) return undefined;
    const newest = messages.findLast((message) => message.role === "assistant" || (!message.waiting && leadInput(timelineMessage(message)) !== undefined));
    return newest?.role === "assistant" ? newest.id : undefined;
  };

  const around = (turn: Turn): Around => ({
    footerMovesOn: turnEnds.footerMovesOn(turn.id),
    lineFollows: turnEnds.lineFollows(turn.id),
    sessionPrompt: opensWithSessionPrompt(turn, turns, promptsWereOwn),
    runs: reports,
    active: useGlobalSessionStatusStore.getState().activeSessionIds,
    cancelled: (id) => findSubagentCancellation(untracked(notices), id),
    runningReply: runningReply(),
    outputOf: (partId) => NativeTranscript.copyableToolOutput(partId) ?? null,
  });

  const promptsAreOwn = () => isOperatorChildSession(useGlobalSessionsStore.getState().entityById.get(untracked(session)?.id ?? ""));

  const rowsOf = (turn: Turn, dirty: boolean, last: string | undefined) => {
    const cached = cache.get(turn.id);
    if (cached && !dirty) return cached;
    const working = drawsWork();
    const inWorkView = turn.id === last || turn.id === carrying;
    const live = working && inWorkView && !finalMessage(turn);
    const shownOpen = { open: open(), closed: closed(), all: groupAll() };
    const fresh = reuseRows(cached ?? [], turnRows(turn, shownOpen, live, toolStates, live && turn.id === last, reasoningSettings(), inWorkView, around(turn)));
    activity.claimChildren(fresh);
    cache.set(turn.id, fresh);
    return fresh;
  };

  const publishPromptPreviews = () => shownPrompts.publish(messages, projection?.messages);

  const publish = (next: Row[], span: Span | null) => {
    const heads: number[] = [];
    const promptIds: string[] = [];
    for (let at = 0; at < turns.length; at += 1) {
      const user = turns[at].user;
      if (!user) continue;
      if (!opensWithSessionPrompt(turns[at], turns, promptsWereOwn)) heads.push(starts[at]);
      promptIds.push(user.id);
    }
    batch(() => {
      for (const watch of rowsWatchers) watch(rows(), next, quiet);
      list.set(snapshotOf(next, list().version, span));
      rows.set(next);
      if (!sameNumbers(heads, sticky())) sticky.set(heads);
      if (!sameStrings(promptIds, prompts())) prompts.set(promptIds);
      publishPromptPreviews();
    });
    activity.showClaimed();
  };

  const publishChanged = (next: Row[], head = 0) => {
    const span = spanBetween(rows(), next, head);
    if (span) {
      publish(next, span);
      return;
    }
    publishPromptPreviews();
    activity.showClaimed();
  };

  const rebuildAll = (reset = false) => {
    indexTurns();
    for (const id of cache.keys()) if (!turnAt.has(id)) cache.delete(id);
    carrying = carryingTurn(turns, drawsWork());
    const own = promptsWereOwn = promptsAreOwn();
    turnEnds.readAll(own);
    const last = lastTurn(turns)?.id;
    const next: Row[] = [];
    starts = [];
    for (const turn of turns) {
      starts.push(next.length);
      for (const row of rowsOf(turn, true, last)) next.push(row);
    }
    if (reset) publish(next, null);
    else publishChanged(next);
  };

  // The server's answer about which sessions run arrives after the transcript is drawn: every turn is read
  // again once it lands, so a turn it does not list stops reading as live. Rows it leaves alone stay drawn.
  effect(() => {
    const listed = serverActive() === true;
    untracked(() => {
      if (listed && workedAtOpen) busy.set(true);
      if (listed) workedAtOpen = false;
      rebuildAll();
    });
  });

  const holdWork = (waiting: boolean) => untracked(() => {
    if (waits() === waiting) return;
    waits.set(waiting);
    rebuildAll();
  });

  const refresh = (changed: ReadonlySet<string>) => {
    const dirty = turnEnds.withMovedFooters(changed);
    let from = Infinity;
    for (const id of dirty) {
      const at = turnAt.get(id);
      if (at !== undefined && at < from) from = at;
    }
    if (from === Infinity) return;
    const old = rows();
    const last = lastTurn(turns)?.id;
    const head = from < starts.length ? starts[from] : old.length;
    const next = old.slice(0, head);
    starts.length = Math.min(starts.length, from);
    for (let at = from; at < turns.length; at += 1) {
      const turn = turns[at];
      starts.push(next.length);
      for (const row of rowsOf(turn, dirty.has(turn.id), last)) next.push(row);
    }
    publishChanged(next, head);
  };

  const turnsMovedByProjection = (): Set<string> | null => {
    const before = turns;
    const last = lastTurn(turns)?.id;
    indexTurns();
    if (before.some((turn, at) => turns[at]?.id !== turn.id)) return null;
    const moved = turns.filter((turn, at) => !before[at] || !sameTurn(before[at], turn)).map((turn) => turn.id);
    return new Set([...moved, last, lastTurn(turns)?.id].filter((id) => id !== undefined));
  };

  const placeMessage = (message: MessageShell): string | undefined => {
    const at = index.get(message.id);
    if (chat) {
      if (at === undefined) {
        index.set(message.id, messages.length);
        messages.push(message);
        hasMessages.set(true);
      } else messages[at] = message;
      return undefined;
    }
    if (at !== undefined) {
      messages[at] = message;
      const turnId = turnOf.get(message.id);
      const turn = turnId === undefined ? undefined : turns[turnAt.get(turnId) ?? -1];
      if (!turn) return undefined;
      if (turn.user?.id === message.id) turn.user = message;
      else if (turn.shell?.id === message.id) turn.shell = message;
      else turn.assistant = turn.assistant.map((existing) => (existing.id === message.id ? message : existing));
      return turn.id;
    }
    index.set(message.id, messages.length);
    messages.push(message);
    hasMessages.set(true);
    if (message.role === "user") {
      const turn: Turn = { id: message.id, user: message, assistant: [] };
      turnAt.set(turn.id, turns.length);
      turns.push(turn);
      turnOf.set(message.id, turn.id);
      return turn.id;
    }
    if (message.role !== "assistant") return undefined;
    const turn = lastTurn(turns);
    if (!turn) return undefined;
    turn.assistant.push(message);
    turnOf.set(message.id, turn.id);
    return turn.id;
  };

  const pending = createPendingPlacement({ session, messageOf, applyChanges: (changes) => applyChanges(changes) });

  const apply = (changes: TranscriptChange[]) => batch(() => {
    revision.update((value) => value + 1);
    pending.liftWaiting(changes);
    applyChanges(changes);
    const id = session()?.id;
    if (id && changes.some((change) => change.kind === "replace")) dropUnreadInboxPrompts(id);
    if (pendingPrompts().length > 0) pending.place();
  });

  const applyChanges = (changes: TranscriptChange[]) => {
    const dirty = new Set<string>();
    let whole = false;
    let calls = false;
    let sent: string | null = null;
    const touch = (turnId: string | undefined) => {
      if (turnId !== undefined) dirty.add(turnId);
    };
    for (const change of changes) {
      if ((change.kind === "replace" || change.kind === "prepend") && change.messages) {
        revert.set(change.revert ?? null);
        const previous = awaitingPrompt && change.kind === "replace" ? new Set(messages.map((message) => message.id)) : null;
        messages = [...change.messages];
        partOwners.forget();
        reindex();
        if (previous) {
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
        partOwners.ownParts(change.message);
        const message = change.message;
        const previous = messages[index.get(message.id) ?? -1];
        const previousLast = lastTurn(turns)?.id;
        const newest = messages.at(-1);
        const wasRunning = untracked(runningReply);
        const affectsBoundary = movesTurnBounds(message) || (previous !== undefined && movesTurnBounds(previous))
          || (fresh && newest !== undefined && movesTurnBounds(newest));
        touch(placeMessage(message));
        if (fresh && !message.waiting && untracked(serverActive) === false) activity.ask();
        if (wasRunning !== undefined && wasRunning !== untracked(runningReply)) touch(turnOf.get(wasRunning));
        if (previousLast !== lastTurn(turns)?.id) touch(previousLast);
        calls ||= message.parts.some((part) => isSubagentTool(part.tool ?? ""));
        whole ||= affectsBoundary || (fresh && runs.length > 0) || (reports.size > 0 && previous?.finish !== message.finish);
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
        partOwners.ownPart(part.id, message.id);
        calls ||= isSubagentTool(part.tool ?? "");
        const updated = { ...message, parts };
        whole ||= isHiddenPrompt(message) !== isHiddenPrompt(updated);
        touch(placeMessage(updated));
      } else if (change.kind === "removed" && change.message) {
        const removed = change.message.id;
        const turnId = turnOf.get(removed);
        if (turnId !== undefined) cache.delete(turnId);
        if (!index.has(removed)) continue;
        messages = messages.filter((message) => message.id !== removed);
        partOwners.forget();
        reindex();
        whole = true;
      } else if (change.kind === "busy") {
        const started = change.busy === true && !untracked(busy);
        workedAtOpen = false;
        busy.set(change.busy === true);
        if (started) activity.ask();
        else if (change.busy === true) activity.read();
        touch(lastTurn(turns)?.id);
      }
    }
    if (chat && !whole && project()) {
      const moved = turnsMovedByProjection();
      if (moved) for (const id of moved) dirty.add(id);
      else whole = true;
    }
    if (whole) rebuildAll();
    else {
      const next = carryingTurn(turns, drawsWork());
      if (next !== carrying) {
        touch(carrying);
        touch(next);
        carrying = next;
      }
      if (dirty.size > 0) refresh(dirty);
      if (calls) updateRuns();
    }
    shown.note(messages);
    if (sent) sentPrompt.set(sent);
  };

  let stop: (() => void) | null = null;

  const updateLeadChat = () => {
    const next = leadChatOf(session()?.id, leadActivity());
    if (sameLeadChat(chat, next)) return;
    chat = next;
    projection = null;
    rebuildAll();
  };

  const openSnapshot = (initiallyOpen: Iterable<string> = []) => {
    pending.hide();
    const opened = source.open();
    batch(() => showOpened(opened, initiallyOpen));
  };

  const showOpened = (opened: ReturnType<TranscriptSource["open"]>, initiallyOpen: Iterable<string>) => {
    const previous = untracked(session)?.id;
    if (previous) {
      left.delete(previous);
      left.set(previous, { rows: new Map(cache), open: untracked(open), closed: untracked(closed), groupAll: untracked(groupAll) });
    }
    const kept = left.get(opened.id);
    left.delete(opened.id);
    for (const id of left.keys()) if (left.size >= KEPT_ROWS) left.delete(id);
    places.scrollRequest.set(null);
    session.set(opened);
    revision.update((value) => value + 1);
    activity.readAfresh();
    revert.set(opened.revert ?? null);
    chat = leadChatOf(opened.id, untracked(leadActivity));
    projection = null;
    messages = [...source.messages()];
    partOwners.forget();
    reindex();
    cache.clear();
    for (const [turn, drawn] of kept?.rows ?? []) cache.set(turn, drawn);
    busy.set(false);
    workedAtOpen = source.busy?.() === true;
    const initial = new Set([...(kept?.open ?? []), ...initiallyOpen]);
    open.set(initial);
    closed.set(kept?.closed ?? new Set());
    groupAll.set(new Set([...(kept?.groupAll ?? []), ...[...initial].filter((key) => key.startsWith("g:"))]));
    rebuildAll(true);
    shown.note(messages);
    pending.place();
  };

  effect(() => {
    for (const { message } of pendingPrompts()) pending.heldBack(message);
    if (stop) untracked(() => batch(pending.place));
  });

  effect(() => {
    leadActivity();
    if (stop) untracked(updateLeadChat);
  });

  effect(() => {
    const id = session()?.id;
    const messageId = revert()?.messageId ?? null;
    if (id) untracked(() => setStagedRevert(id, messageId));
  });

  const followChanges = () => {
    stop?.();
    stop = followTranscript({
      source,
      session,
      rows,
      apply,
      readServerActive: activity.read,
      updateLeadChat,
      reproject,
      updateRuns,
      recordsMoveTurns: () => promptsAreOwn() !== promptsWereOwn || unknownChildren.some((id) => sessionStartedAt(id) !== undefined),
      rebuildAll,
      refresh,
    });
  };

  return {
    session,
    revert,
    revision,
    /** The message a part belongs to. */
    ownerOfPart,
    notices,
    siblingCalls: (partId: string) => (messages[index.get(ownerOfPart(partId) ?? "") ?? -1]?.parts ?? [])
      .filter((part) => part.kind === "tool" && part.id !== partId).map((part) => toolPart(part, toolStates)),
    /** The newest delivered prompt or answer, also one a lead's Chat hides, so it can change while `rows()` does not. */
    lastConversationMessage: shown.lastConversation,
    messages: shown.all,
    shownText: (messageId: string) => hiddenReplyText(projection, messageId),
    assistantMessageIds: (turnId: string) => turns[turnAt.get(turnId) ?? -1]?.assistant.map((message) => message.id) ?? [],
    busy,
    running,
    holdWork,
    lead,
    hasMessages,
    idleOnServer: () => serverActive() === false,
    rows,
    list,
    watchRows(watch: (previous: readonly Row[], next: readonly Row[], quiet: boolean) => void) {
      rowsWatchers.add(watch);
      return () => {
        rowsWatchers.delete(watch);
      };
    },
    sticky,
    /** The prompts' message ids, oldest first; a new array only when they change. */
    prompts,
    /** The readable prompts with their preview text, oldest first; a new array only when they change. */
    promptPreviews: shownPrompts.previews,
    shownPromptPreviews: shownPrompts.shownPreviews,
    /** The shown prompts' whole texts, read from the source when the prompts change and asked for. */
    promptTexts: shownPrompts.texts,
    sentPrompt,
    selection,
    search,
    quotes,
    select: (text: string) => selection.set(text),
    firstMessageId: () => messages[0]?.id ?? null,
    unreadReply: (unreadSince: number | undefined, working: boolean) => findUnreadReply(turns, rows(), unreadSince, working, ownerOfPart),
    lastReplyUnfinished: () => {
      const turn = lastTurn(turns);
      const reply = turn?.assistant.at(-1);
      return turn?.user != null && reply !== undefined && reply.completed == null;
    },
    scrollRequest: places.scrollRequest,
    scrollToRow: places.scrollToRow,
    scrollToEnd: places.scrollToEnd,
    scrollToRowAt: places.scrollToRowAt,
    revealMessage: places.revealMessage,
    rowOfMessage: places.rowOfMessage,
    rowOfTextPart: places.rowOfTextPart,
    indexOfRowKey: places.indexOfRowKey,
    messageOfRow: places.messageOfRow,
    anchorAt: places.anchorAt,
    indexOfAnchor: places.indexOfAnchor,
    isOpen: expansion.isOpen,
    toggle: expansion.toggle,
    keepOpen: expansion.keepOpen,
    toggleGroupMore: expansion.toggleGroupMore,
    openTurn: expansion.openTurn,
    open: openSnapshot,
    follow: followChanges,
    load(initiallyOpen: Iterable<string> = []) {
      openSnapshot(initiallyOpen);
      followChanges();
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
      pending.hide();
    },
  };
}
