import { batch, computed, effect, signal, untracked } from "nsh";
import { Transcript as NativeTranscript, type MessageShell, type PartShell, type SessionShell, type TranscriptChange } from "openchamber-native";

import { dropPendingPrompt, dropUnreadInboxPrompts, notePendingPromptDrawn, notePendingPromptsHidden, pendingPrompts } from "../chat/pending-prompts";
import { promptSkillNames } from "../chat/prompt-skills";
import { createNoticeHold } from "../chat/held-notices";
import { setStagedRevert } from "../chat/staged-reverts";
import { projectLeadChat, sameProjection, sameTurn, type LeadProjection } from "../chat/lead-conversation";
import { findUnreadReply, type RowAnchor } from "../chat/open-position";
import { promptPreviewsOf, samePromptPreviews, type PromptPreview } from "../chat/prompt-previews";
import { carryingTurn, reuseRows, splitTurns, toolPart, turnRows, type Around, type Row, type Turn } from "../chat/rows";
import { finalMessage, footerMovesOn, isHiddenPrompt, keepShownReports, lastTurn, lineFollows, movesTurnBounds, opensWithSessionPrompt, subagentReports, timelineMessage } from "../chat/turns";
import { runningSubagentRuns, withRunningRuns } from "../chat/running-runs";
import type { SubagentReport } from "../chat/subagent-outcome";
import type { TranscriptMessage, TranscriptSource } from "../sources/transcript-source";
import { opencodeClient } from "@/lib/opencode/client";
import { showRunningSubagents } from "../state/session-events-bridge";
import { leadActivity, leadChatOf, sameLeadChat, type LeadChat } from "../state/lead-chat";
import { sessionStartedAt, subscribeSessionRecords } from "../state/session-records";
import { dropReplyCommandRows } from "../chat/reply-command-state";
import { toggled } from "../lib/toggled";
import { createTranscriptSearch } from "./transcript-search";
import type { Message } from "@/lib/opencode/model";
import { findSubagentCancellation } from "@/lib/opencode/subagent-run";
import { isOperatorChildSession } from "@/lib/sessionOperatorChild";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";
import { isSubagentTool } from "@/lib/opencode/tools";
import { selectWorkflowsShown } from "@/lib/workflows/availability";
import { useWorkflowRunsStore } from "@/lib/workflows/store";
import { useGlobalSessionStatusStore } from "@/sync/global-session-status";
import { subscribeStreamGap } from "@/sync/stream-gap";
import { KEPT_CHATS, snapshotOf, spanBetween, type RowSnapshot, type Span } from "./row-snapshot";

export type TranscriptStore = ReturnType<typeof createTranscriptStore>;

const sameNumbers = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((value, at) => value === b[at]);
const sameStrings = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((value, at) => value === b[at]);

// A tool call's input and metadata stay in Rust; the activity summary reads them for file and script tools.
const toolStates = (partId: string) => NativeTranscript.toolState(partId);

export function createTranscriptStore(source: TranscriptSource) {
  const session = signal<SessionShell | null>(null);
  const revert = signal<SessionShell["revert"]>(null);
  const revision = signal(0);
  const busy = signal(false);
  // React's directory bootstrap reads the server's active sessions and treats every other session as
  // idle (sync/session-actions.ts, sync/materialization.ts): a native row's busy comes from the session's
  // busy/idle times, which stay set for a turn the server no longer runs. A turn that is not running there
  // has ended, so its unfinished tool calls are interrupted, not waiting.
  const serverActive = signal<boolean | null>(null);
  const unclaimed = new Set<string>();
  let runningChildren: string[] = [];
  let activeRead = 0;
  const readServerActive = () => {
    const shell = session();
    if (!shell) return;
    const read = ++activeRead;
    void opencodeClient.getActiveSessionStatuses(shell.directory).then((statuses) => {
      if (read !== activeRead) return;
      unclaimed.clear();
      for (const id of Object.keys(statuses ?? {})) if (id !== shell.id) unclaimed.add(id);
      serverActive.set(statuses ? shell.id in statuses : null);
      claimChildren(untracked(rows));
      showClaimed();
    }, () => {});
  };
  const askServerActive = () => {
    if (untracked(serverActive) === false) serverActive.set(null);
    readServerActive();
  };
  const running = computed(() => busy() && serverActive() !== false);
  let chat: LeadChat | null = null;
  let projection: LeadProjection | null = null;
  const lead = signal<Omit<LeadProjection, "messages"> | null>(null);
  const hasMessages = signal(false);
  const lastConversation = signal<MessageShell | undefined>(undefined);
  const drawsWork = () => running() && !projection?.background;
  const open = signal<ReadonlySet<string>>(new Set());
  // What the reader closed while it would show by itself (see Expansion in chat/rows.ts).
  const closed = signal<ReadonlySet<string>>(new Set());
  // Live groups the reader expanded past the seven-row preview ("Show less" / "Show N earlier").
  const groupAll = signal<ReadonlySet<string>>(new Set());
  const rows = signal<Row[]>([]);
  const list = signal<RowSnapshot>(snapshotOf([], null, null));
  const sticky = signal<number[]>([]);
  const prompts = signal<readonly string[]>([]);
  const promptPreviews = signal<readonly PromptPreview[]>([]);
  const shownPromptPreviews = signal<readonly PromptPreview[]>([]);
  // The whole texts, read over the bridge once per prompt set (promptPreviews only changes with it).
  let textsFor: { prompts: readonly PromptPreview[]; pending: ReturnType<typeof pendingPrompts>; texts: ReadonlyMap<string, string> } | null = null;
  const sentPrompt = signal<string | null>(null);
  const selection = signal("");
  const scrollRequest = signal<{ index: number; viewOffset?: number } | { end: true } | null>(null);

  const rowsWatchers = new Set<(previous: readonly Row[], next: readonly Row[], quiet: boolean) => void>();
  let quiet = false;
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
  let notices: Message[] = [];
  let runs: readonly MessageShell[] = [];
  let promptsWereOwn = false;
  let unknownChildren: string[] = [];
  let movedFooters = new Set<string>();
  let linesBelow = new Set<string>();
  // Built on first use and then kept in step with each change, never rebuilt per change: a new row
  // asks for its part's owner as it mounts, and a long session holds thousands of parts.
  let partOwners: Map<string, string> | null = null;

  const ownerOfPart = (partId: string) => {
    if (!partOwners) {
      partOwners = new Map();
      for (const message of messages) for (const part of message.parts) partOwners.set(part.id, message.id);
    }
    return partOwners.get(partId);
  };

  const search = createTranscriptSearch({
    ownerOfPart,
    textPartsOf: (messageId) => {
      const at = index.get(messageId);
      if (at === undefined) return [];
      return messages[at].parts.filter((part) => part.kind === "text").map((part) => part.id);
    },
    countMatches: (partId, terms) => NativeTranscript.countMatches(partId, terms, untracked(promptSkillNames)),
  });

  const messageOfRow = (row: Row): string | undefined => {
    if (row.kind === "user" || row.kind === "origin") return row.messageId;
    if (row.kind === "footer") return row.key.slice(2);
    if ("partId" in row) return ownerOfPart(row.partId);
    const turn = turns[turnAt.get(row.turnId) ?? -1];
    return turn?.loose?.id ?? turn?.assistant[0]?.id;
  };

  const reindex = () => {
    index = new Map(messages.map((message, at) => [message.id, at]));
    hasMessages.set(messages.length > 0);
  };

  const noteLastConversation = () => lastConversation.set(
    messages.findLast((message) => (message.role === "user" && !message.waiting) || message.role === "assistant"),
  );

  const partOf = (part: PartShell) => toolPart(part, toolStates);
  const project = (): boolean => {
    if (!chat) {
      projection = null;
      lead.set(null);
      return false;
    }
    const next = projectLeadChat(messages, chat, partOf);
    if (sameProjection(projection, next)) return false;
    const previous = lead();
    if (previous?.background !== next.background || previous.hasHuman !== next.hasHuman) lead.set({ background: next.background, hasHuman: next.hasHuman });
    projection = next;
    return true;
  };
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
    notices = messages.filter((message) => message.role === "notice").map(timelineMessage);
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

  const around = (turn: Turn): Around => ({
    footerMovesOn: movedFooters.has(turn.id),
    lineFollows: linesBelow.has(turn.id),
    sessionPrompt: opensWithSessionPrompt(turn, turns, promptsWereOwn),
    runs: reports,
    active: useGlobalSessionStatusStore.getState().activeSessionIds,
    cancelled: (id) => findSubagentCancellation(notices, id),
  });

  const promptsAreOwn = () => isOperatorChildSession(useGlobalSessionsStore.getState().entityById.get(untracked(session)?.id ?? ""));

  const reasoningSettings = () => {
    const state = useUIStore.getState();
    return { show: state.showReasoningTraces, collapsible: state.collapsibleThinkingBlocks, expandWhileStreaming: state.expandReasoningWhileStreaming, keepNotes: state.keepStepNotes };
  };

  const rowsOf = (turn: Turn, dirty: boolean, last: string | undefined) => {
    const cached = cache.get(turn.id);
    if (cached && !dirty) return cached;
    const working = drawsWork();
    const inWorkView = turn.id === last || turn.id === carrying;
    const live = working && inWorkView && !finalMessage(turn);
    const expansion = { open: open(), closed: closed(), all: groupAll() };
    const fresh = reuseRows(cached ?? [], turnRows(turn, expansion, live, toolStates, live && turn.id === last, reasoningSettings(), inWorkView, around(turn)));
    claimChildren(fresh);
    cache.set(turn.id, fresh);
    return fresh;
  };

  const claimChildren = (built: readonly Row[]) => {
    if (unclaimed.size === 0) return;
    for (const row of built) {
      if (row.kind === "tool" && row.subagent && !row.subagent.label && unclaimed.delete(row.subagent.childId)) runningChildren.push(row.subagent.childId);
    }
  };
  const showClaimed = () => {
    if (runningChildren.length === 0) return;
    const children = runningChildren;
    runningChildren = [];
    showRunningSubagents(untracked(session)?.directory ?? "", children);
  };

  const ownParts = (message: MessageShell) => {
    if (!partOwners) return;
    const previous = messages[index.get(message.id) ?? -1];
    if (previous) for (const part of previous.parts) partOwners.delete(part.id);
    for (const part of message.parts) partOwners.set(part.id, message.id);
  };

  // A prompt's text can change while its row does not (the row keeps only whether it is blank).
  const publishPromptPreviews = () => {
    const next = promptPreviewsOf(messages);
    if (!samePromptPreviews(next, promptPreviews())) promptPreviews.set(next);
    const shown = projection ? promptPreviewsOf(projection.messages) : promptPreviews();
    if (!samePromptPreviews(shown, shownPromptPreviews())) shownPromptPreviews.set(shown);
  };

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
    showClaimed();
  };

  const publishChanged = (next: Row[], head = 0) => {
    const span = spanBetween(rows(), next, head);
    if (span) {
      publish(next, span);
      return;
    }
    publishPromptPreviews();
    showClaimed();
  };

  const rebuildAll = (reset = false) => {
    indexTurns();
    for (const id of cache.keys()) if (!turnAt.has(id)) cache.delete(id);
    carrying = carryingTurn(turns, drawsWork());
    const own = promptsWereOwn = promptsAreOwn();
    movedFooters = new Set(turns.filter((turn, at) => footerMovesOn(turn, turns[at + 1], own)).map((turn) => turn.id));
    linesBelow = new Set(turns.filter((_, at) => lineFollows(turns[at + 1], own)).map((turn) => turn.id));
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
    serverActive();
    untracked(() => rebuildAll());
  });

  const withMovedFooters = (dirty: ReadonlySet<string>): ReadonlySet<string> => {
    const own = promptsAreOwn();
    const all = new Set(dirty);
    for (const id of dirty) {
      const at = turnAt.get(id);
      if (at === undefined) continue;
      for (const index of [at - 1, at]) {
        const turn = turns[index];
        if (!turn) continue;
        const next = turns[index + 1];
        for (const [known, now] of [[movedFooters, footerMovesOn(turn, next, own)], [linesBelow, lineFollows(next, own)]] as const) {
          if (now === known.has(turn.id)) continue;
          if (!known.delete(turn.id)) known.add(turn.id);
          all.add(turn.id);
        }
      }
    }
    return all;
  };

  const refresh = (changed: ReadonlySet<string>) => {
    const dirty = withMovedFooters(changed);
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

  const unechoed = new Map<string, MessageShell>();
  const heldBack = createNoticeHold(() => session()?.id);
  const placePending = () => {
    const id = session()?.id;
    const waiting = pendingPrompts().filter((prompt) => prompt.sessionId === id && !heldBack(prompt.message));
    const kept = new Set(waiting.map((prompt) => prompt.message.id));
    const changes: TranscriptChange[] = [];
    for (const [messageId, shell] of unechoed) {
      if (kept.has(messageId)) continue;
      unechoed.delete(messageId);
      if (messages[index.get(messageId) ?? -1] === shell) changes.push({ kind: "removed", message: shell });
    }
    for (const { message } of waiting) {
      const at = index.get(message.id);
      const drawn = unechoed.get(message.id);
      if (at !== undefined && messages[at] !== drawn) {
        dropPendingPrompt(message.id);
        continue;
      }
      if (at !== undefined && drawn === message) continue;
      unechoed.set(message.id, message);
      notePendingPromptDrawn(message.id);
      changes.push({ kind: "message", message });
    }
    if (changes.length > 0) applyChanges(changes);
  };

  const liftWaiting = (changes: readonly TranscriptChange[]) => {
    if (!changes.some(({ kind, message }) => kind === "message" && message && !index.has(message.id))) return;
    const lifted = [...unechoed.values()].filter((shell) => shell.waiting && messages[index.get(shell.id) ?? -1] === shell);
    for (const shell of lifted) unechoed.delete(shell.id);
    if (lifted.length > 0) applyChanges(lifted.map((message) => ({ kind: "removed", message })));
  };

  const apply = (changes: TranscriptChange[]) => batch(() => {
    revision.update((value) => value + 1);
    liftWaiting(changes);
    applyChanges(changes);
    const id = session()?.id;
    if (id && changes.some((change) => change.kind === "replace")) dropUnreadInboxPrompts(id);
    if (pendingPrompts().length > 0) placePending();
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
        partOwners = null;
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
        ownParts(change.message);
        const message = change.message;
        const previous = messages[index.get(message.id) ?? -1];
        const previousLast = lastTurn(turns)?.id;
        const newest = messages.at(-1);
        const affectsBoundary = movesTurnBounds(message) || (previous !== undefined && movesTurnBounds(previous))
          || (fresh && newest !== undefined && movesTurnBounds(newest));
        touch(placeMessage(message));
        if (fresh && !message.waiting && untracked(serverActive) === false) askServerActive();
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
        partOwners?.set(part.id, message.id);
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
        partOwners = null;
        reindex();
        whole = true;
      } else if (change.kind === "busy") {
        const started = change.busy === true && !untracked(busy);
        busy.set(change.busy === true);
        if (started) askServerActive();
        else if (change.busy === true) readServerActive();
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
    noteLastConversation();
    if (sent) sentPrompt.set(sent);
  };

  let stop: (() => void) | null = null;

  const hidePending = () => {
    const shown = [...unechoed.keys()];
    unechoed.clear();
    notePendingPromptsHidden(shown);
  };

  const updateLeadChat = () => {
    const next = leadChatOf(session()?.id, leadActivity());
    if (sameLeadChat(chat, next)) return;
    chat = next;
    projection = null;
    rebuildAll();
  };

  const openSnapshot = (initiallyOpen: Iterable<string> = []) => {
    hidePending();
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
    for (const id of left.keys()) if (left.size >= KEPT_CHATS) left.delete(id);
    scrollRequest.set(null);
    session.set(opened);
    revision.update((value) => value + 1);
    serverActive.set(null);
    unclaimed.clear();
    readServerActive();
    revert.set(opened.revert ?? null);
    chat = leadChatOf(opened.id, untracked(leadActivity));
    projection = null;
    messages = [...source.messages()];
    partOwners = null;
    reindex();
    cache.clear();
    for (const [turn, drawn] of kept?.rows ?? []) cache.set(turn, drawn);
    busy.set(false);
    const initial = new Set([...(kept?.open ?? []), ...initiallyOpen]);
    open.set(initial);
    closed.set(kept?.closed ?? new Set());
    groupAll.set(new Set([...(kept?.groupAll ?? []), ...[...initial].filter((key) => key.startsWith("g:"))]));
    rebuildAll(true);
    noteLastConversation();
    placePending();
  };

  effect(() => {
    for (const { message } of pendingPrompts()) heldBack(message);
    if (stop) untracked(() => batch(placePending));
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
    const unsubscribe = source.subscribe(apply);
    const unsubscribeSettings = useUIStore.subscribe((next, previous) => {
      if (next.showReasoningTraces !== previous.showReasoningTraces
        || next.collapsibleThinkingBlocks !== previous.collapsibleThinkingBlocks
        || next.expandReasoningWhileStreaming !== previous.expandReasoningWhileStreaming
        || next.keepStepNotes !== previous.keepStepNotes) rebuildAll();
      else if (selectWorkflowsShown(next) !== selectWorkflowsShown(previous)) updateRuns();
    });
    const unsubscribeGap = subscribeStreamGap(readServerActive);
    updateLeadChat();
    const unsubscribeRecords = subscribeSessionRecords(() => {
      updateLeadChat();
      if (promptsAreOwn() !== promptsWereOwn || unknownChildren.some((id) => sessionStartedAt(id) !== undefined)) rebuildAll();
      else updateRuns();
    });
    const unsubscribeActive = useGlobalSessionStatusStore.subscribe((next, previous) => {
      if (next.activeSessionIds === previous.activeSessionIds) return;
      const moved = rows().filter((row) => row.kind === "tool" && row.subagent !== undefined
        && next.activeSessionIds.has(row.subagent.childId) !== previous.activeSessionIds.has(row.subagent.childId));
      if (moved.length > 0) refresh(new Set(moved.map((row) => row.turnId)));
      updateRuns();
    });
    const unsubscribeWorkflows = useWorkflowRunsStore.subscribe((next, previous) => {
      const id = untracked(session)?.id ?? "";
      if (next.bySession[id] !== previous.bySession[id]) updateRuns();
    });
    stop = () => { unsubscribe(); unsubscribeSettings(); unsubscribeGap(); unsubscribeRecords(); unsubscribeActive(); unsubscribeWorkflows(); };
  };

  return {
    session,
    revert,
    revision,
    /** The message a part belongs to. */
    ownerOfPart,
    siblingCalls: (partId: string) => (messages[index.get(ownerOfPart(partId) ?? "") ?? -1]?.parts ?? [])
      .filter((part) => part.kind === "tool" && part.id !== partId).map((part) => toolPart(part, toolStates)),
    /** The newest delivered prompt or answer, also one a lead's Chat hides, so it can change while `rows()` does not. */
    lastConversationMessage: lastConversation,
    assistantMessageIds: (turnId: string) => turns[turnAt.get(turnId) ?? -1]?.assistant.map((message) => message.id) ?? [],
    busy,
    running,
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
    promptPreviews,
    shownPromptPreviews,
    /** The shown prompts' whole texts, read from the source when the prompts change and asked for. */
    promptTexts: (): ReadonlyMap<string, string> => {
      const current = promptPreviews();
      const pending = pendingPrompts();
      if (textsFor?.prompts !== current || textsFor.pending !== pending) textsFor = { prompts: current, pending, texts: new Map((source.promptTexts?.() ?? []).map((prompt) => [prompt.id, prompt.text])) };
      return textsFor.texts;
    },
    sentPrompt,
    selection,
    scrollRequest,
    search,
    select: (text: string) => selection.set(text),
    scrollToRow: (index: number) => scrollRequest.set({ index }),
    scrollToEnd: () => scrollRequest.set({ end: true }),
    revealMessage(id: string): boolean {
      const row = this.rowOfMessage(id);
      if (row < 0) return false;
      scrollRequest.set({ index: row });
      return true;
    },
    firstMessageId: () => messages[0]?.id ?? null,
    /** The message's first row, opening its folded turn when needed; -1 when the message is not loaded or has no row. */
    rowOfMessage(id: string): number {
      const at = index.get(id);
      if (at === undefined) return -1;
      const message = messages[at];
      const parts = new Set(message.parts.map((part) => part.id));
      const locate = () => rows().findIndex((row) =>
        row.kind === "user" || row.kind === "origin" ? row.messageId === id :
        ("partId" in row && parts.has(row.partId)) || row.key === `f:${id}`);
      let row = locate();
      if (row < 0) {
        const turn = turns.find((item) => item.assistant.some((assistant) => assistant.id === id));
        if (!turn) return -1;
        this.openTurn(turn.id);
        row = locate();
      }
      return row;
    },
    /** The row that draws a text part, opening its folded turn when needed; -1 when the part has none. */
    rowOfTextPart(messageId: string, partId: string): number {
      const locate = () => rows().findIndex((row) => row.kind === "user" || row.kind === "origin" ? row.partIds.includes(partId) : row.kind === "text" && row.partId === partId);
      const row = locate();
      const turnId = turnOf.get(messageId);
      if (row >= 0 || turnId === undefined) return row;
      this.openTurn(turnId);
      return locate();
    },
    unreadReply: (unreadSince: number | undefined, working: boolean) => findUnreadReply(turns, rows(), unreadSince, working, ownerOfPart),
    indexOfRowKey: (anchor: { rowKey: string }) => {
      const at = rows().findIndex((row) => row.key === anchor.rowKey);
      return at < 0 ? undefined : at;
    },
    messageOfRow,
    anchorAt(index: number, offsetTop: number): RowAnchor | null {
      const row = rows()[index];
      const messageId = row ? messageOfRow(row) : undefined;
      return row && messageId !== undefined ? { rowKey: row.key, messageId, offsetTop } : null;
    },
    indexOfAnchor(anchor: RowAnchor): number {
      const exact = rows().findIndex((row) => row.key === anchor.rowKey);
      return exact >= 0 ? exact : rows().findIndex((row) => messageOfRow(row) === anchor.messageId);
    },
    scrollToRowAt: (index: number, viewOffset: number) => scrollRequest.set({ index, viewOffset }),
    isOpen: (key: string) => open().has(key) || !closed().has(key),
    open: openSnapshot,
    follow: followChanges,
    load(initiallyOpen: Iterable<string> = []) {
      openSnapshot(initiallyOpen);
      followChanges();
    },
    toggle(row: Row) {
      if (row.kind === "group" || row.kind === "fold" || row.kind === "reasoning" || (row.kind === "tool" && row.script)) {
        const nextOpen = new Set(open());
        const nextClosed = new Set(closed());
        if (row.open) {
          nextOpen.delete(row.key);
          nextClosed.add(row.key);
        } else {
          nextClosed.delete(row.key);
          nextOpen.add(row.key);
        }
        open.set(nextOpen);
        closed.set(nextClosed);
        refresh(new Set([row.turnId]));
        return;
      }
      open.set(toggled(open(), row.key));
      refresh(new Set([row.turnId]));
    },
    keepOpen(row: Row) {
      if (row.kind !== "tool" || !row.open || open().has(row.key)) return;
      open.set(new Set(open()).add(row.key));
      refresh(new Set([row.turnId]));
    },
    toggleGroupMore(row: Row) {
      if (row.kind !== "group") return;
      groupAll.set(toggled(groupAll(), row.key));
      refresh(new Set([row.turnId]));
    },
    openTurn(turnId: string) {
      const next = new Set(open());
      const all = new Set(groupAll());
      const turn = turns[turnAt.get(turnId) ?? -1];
      if (!turn) return;
      next.add(`fold:${turnId}`);
      for (const row of turnRows(turn, { open: next }, false, toolStates, false, reasoningSettings())) {
        if (row.kind === "group") {
          next.add(row.key);
          all.add(row.key);
        }
        if (row.kind === "reasoning" || (row.kind === "tool" && row.expandable)) next.add(row.key);
      }
      open.set(next);
      groupAll.set(all);
      quiet = true;
      refresh(new Set([turnId]));
      quiet = false;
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
      hidePending();
    },
  };
}
