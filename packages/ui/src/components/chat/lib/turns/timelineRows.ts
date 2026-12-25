import { isHiddenUserMessage } from '../../message/hiddenUserMessage';
import { isActivityRowDrawn, liveSegmentOf, segmentActivity, visibleMessageParts, type ActivitySegment, isUnshownLiveText } from './activityGroups';
import { answerChunkCuts } from './answerChunks';
import { getLiveFinalMessage, getShownPages, hasLiveActivity } from './liveActivity';
import type { TimelineEntry } from './timelineEntries';
import type { ExchangePlan } from './exchanges';
import type { ChatMessageEntry } from './types';
import type { Part } from '@/lib/opencode/model';

type TurnEntry = Extract<TimelineEntry, { kind: 'turn' }>;
type UngroupedEntry = Extract<TimelineEntry, { kind: 'ungrouped' }>;

export type TextCut = { partId: string; offset: number };

export type MessageSlice = {
    from?: TextCut;
    to?: TextCut;
    index: number;
    count: number;
};

type GroupRef = { key: string; messageIds: string[] };

export type TimelineRow =
    | { kind: 'ungrouped'; key: string; entry: UngroupedEntry }
    | ({ kind: 'turn-head'; key: string } & TurnRowFields)
    | ({ kind: 'turn-fold'; key: string; hiddenItems?: number; live: boolean } & TurnRowFields)
    | ({ kind: 'turn-line'; key: string; open: boolean; unread: boolean; wake: boolean; groups: GroupRef[] } & TurnRowFields)
    | ({ kind: 'earlier-lines'; key: string; exchangeId: string; hiddenTurnIds: string[]; open: boolean; groups: GroupRef[] } & TurnRowFields)
    | ({ kind: 'turn-group'; key: string; parts: Part[]; messageIds: string[]; open: boolean; preview: boolean; more: GroupMore | null } & TurnRowFields)
    | ({
        kind: 'turn-message';
        key: string;
        messageId: string;
        slice: MessageSlice | null;
        previewGroup?: string;
        rollingPreview?: boolean;
    } & TurnRowFields);

type TurnRowFields = {
    entry: TurnEntry;
    gapBelow: boolean;
    sessionPrompt: boolean;
    depth: number;
    lineKeys?: readonly string[];
};

export type SupersededTurns = {
    plan: ExchangePlan;
    folded: ReadonlySet<string>;
    unreadSince: number | undefined;
};

export type TimelineRowsOptions = {
    isTurnHeld?: (turnId: string) => boolean;
    working?: boolean;
    superseded?: SupersededTurns;
    expandedTurns: ReadonlyMap<string, boolean>;
    showReasoningTraces: boolean;
    keepNotes?: boolean;
};

const isMessageCompleted = (message: ChatMessageEntry): boolean => (
    message.info.role === 'assistant' && (message.info.time.completed ?? 0) > 0
);

const PARTS_PER_ROW = 24;

const messageCuts = (message: ChatMessageEntry, showReasoningTraces: boolean): TextCut[] => {
    const completed = isMessageCompleted(message);
    const cuts: TextCut[] = [];
    let partsInRow = 0;
    for (const part of visibleMessageParts(message, showReasoningTraces)) {
        if (partsInRow === PARTS_PER_ROW) {
            cuts.push({ partId: part.id, offset: 0 });
            partsInRow = 0;
        }
        partsInRow += 1;
        if (!completed || part.type !== 'text' || part.time?.end === undefined) continue;
        const textCuts = answerChunkCuts(part);
        for (const offset of textCuts) cuts.push({ partId: part.id, offset });
        if (textCuts.length > 0) partsInRow = 1;
    }
    return cuts;
};

const sliceKey = (cut: TextCut) => `${cut.partId}:${cut.offset}`;

const LIVE_GROUP_ROWS = 7;

export type GroupMore = { hidden: number; open: boolean };

export const groupAllKey = (groupKey: string): string => `all:${groupKey}`;

type GroupView = 'closed' | 'preview' | 'all';

const groupView = (key: string, expansion: ReadonlyMap<string, boolean>, deep: boolean, running: boolean): GroupView => {
    const open = expansion.get(key);
    if (!running) return open ?? deep ? 'all' : 'closed';
    if (open === false) return 'closed';
    return expansion.get(groupAllKey(key)) ?? deep ? 'all' : 'preview';
};

export const AFTER_LAST_PART: TextCut = { partId: 'after-last-part', offset: 0 };

type Piece = { from?: TextCut; to?: TextCut; segment: ActivitySegment | undefined; partIds: string[]; text: boolean };

const messagePieces = (message: ChatMessageEntry, segmentByPart: ReadonlyMap<string, ActivitySegment>, showReasoningTraces: boolean, splitNotes: boolean, holdUnshownText: boolean): Piece[] => {
    const parts = visibleMessageParts(message, showReasoningTraces).filter((part) => !(holdUnshownText && isUnshownLiveText(part, message)));
    const innerCuts = messageCuts(message, showReasoningTraces);
    const pieces: Piece[] = [];
    parts.forEach((part, index) => {
        const segment = segmentByPart.get(part.id);
        const previous = pieces.at(-1);
        const cutHere = innerCuts.some((cut) => cut.partId === part.id && cut.offset === 0);
        const text = part.type === 'text';
        const sameKind = !splitNotes || segment?.grouped === true || previous?.text === text;
        const sameLine = previous !== undefined && sameKind && (previous.segment === segment || (!previous.segment?.phase && !segment?.phase));
        if (!sameLine || cutHere) {
            const from = index === 0 ? undefined : { partId: part.id, offset: 0 };
            if (previous) previous.to = from;
            pieces.push({ from, segment, partIds: [], text });
        }
        pieces.at(-1)?.partIds.push(part.id);
        for (const cut of innerCuts) {
            if (cut.partId !== part.id || cut.offset === 0) continue;
            const open = pieces.at(-1);
            if (open) open.to = cut;
            pieces.push({ from: cut, segment, partIds: [part.id], text });
        }
    });
    return pieces.length > 0 ? pieces : [{ segment: undefined, partIds: [], text: false }];
};

const isWorkInView = (entry: TurnEntry): boolean => entry.isLastTurn || entry.carriesOn === true;

type GroupedRows = { rows: TimelineRow[]; partIdsByRow: Map<TimelineRow, readonly string[]> };

const groupedRows = (entry: TurnEntry, options: TimelineRowsOptions, fields: TurnRowFields): GroupedRows => {
    const { assistantMessages } = entry.turn;
    const partIdsByRow = new Map<TimelineRow, readonly string[]>();
    const live = isWorkInView(entry) && options.working === true && !getLiveFinalMessage(assistantMessages);
    const segments = segmentActivity(assistantMessages, options.showReasoningTraces, live);
    const segmentByPart = new Map(segments.flatMap((segment) => segment.parts.map((part) => [part.id, segment] as const)));
    const lastSegment = live ? liveSegmentOf(segments) : undefined;
    const liveRows = lastSegment?.parts.filter(isActivityRowDrawn) ?? [];
    const livePartIds = new Set(liveRows.slice(-LIVE_GROUP_ROWS).map((part) => part.id));
    const hiddenLiveRows = Math.max(0, liveRows.length - LIVE_GROUP_ROWS);
    const started = new Set<string>();
    const rows: TimelineRow[] = [];
    const { turnId } = entry.turn;
    const deep = options.expandedTurns.get(turnId) === true && options.expandedTurns.get(deepExpansionKey(turnId)) === true;
    assistantMessages.forEach((message, messageIndex) => {
        const messageId = message.info.id;
        const isLast = messageIndex === assistantMessages.length - 1;
        const pieces = messagePieces(message, segmentByPart, options.showReasoningTraces, options.keepNotes === true, live && isLast);
        const emitted: Array<{ row: Extract<TimelineRow, { kind: 'turn-message' }>; piece: Pick<Piece, 'from' | 'to'>; keyFrom?: TextCut }> = [];
        pieces.forEach((piece, index) => {
            const { segment } = piece;
            const view = segment?.grouped ? groupView(segment.key, options.expandedTurns, deep, segment === lastSegment) : 'all';
            const open = view === 'all';
            if (segment?.grouped && !started.has(segment.key)) {
                started.add(segment.key);
                const more = segment === lastSegment && view !== 'closed' && hiddenLiveRows > 0 ? { hidden: hiddenLiveRows, open } : null;
                rows.push({ kind: 'turn-group', ...fields, key: segment.key, parts: segment.parts, messageIds: segment.messageIds, open: view !== 'closed', preview: view === 'preview', more });
            }
            const running = view === 'preview' && piece.partIds.some((id) => livePartIds.has(id));
            const firstLive = running && !open ? piece.partIds.findIndex((id) => livePartIds.has(id)) : 0;
            const endsTurn = isLast && index === pieces.length - 1 && (live || message.info.role !== 'assistant' || message.info.error !== undefined || message.info.finish === 'stop');
            if (!open && !running && !endsTurn) return;
            const row: Extract<TimelineRow, { kind: 'turn-message' }> = {
                kind: 'turn-message',
                ...fields,
                depth: segment?.grouped && (open || running) ? 1 : 0,
                lineKeys: segment?.grouped && (open || running) ? [segment.key] : undefined,
                key: `step:${messageId}`,
                messageId,
                slice: null,
            };
            if (running && segment) {
                row.previewGroup = segment.key;
                row.rollingPreview = hiddenLiveRows > 0;
            }
            const shownFrom = firstLive > 0 ? { partId: piece.partIds[firstLive], offset: 0 } : piece.from;
            emitted.push(open || running ? { row, piece: { from: shownFrom, to: piece.to }, keyFrom: piece.from } : { row, piece: { from: AFTER_LAST_PART }, keyFrom: AFTER_LAST_PART });
            partIdsByRow.set(row, piece.partIds);
            rows.push(row);
        });
        emitted.forEach(({ row, piece: { from, to }, keyFrom }, index) => {
            if (!from && !to) return;
            row.key = keyFrom ? `step:${messageId}:${sliceKey(keyFrom)}` : row.key;
            row.slice = { from, to, index, count: emitted.length };
        });
    });
    return { rows, partIdsByRow };
};

const WORK_ITEMS = 6;

export const deepExpansionKey = (turnId: string): string => `deep:${turnId}`;

const unifiedRows = (entry: TurnEntry, options: TimelineRowsOptions, fields: TurnRowFields, heldKeys: readonly string[]): TimelineRow[] => {
    const { turn } = entry;
    const { rows: work, partIdsByRow } = groupedRows(entry, options, fields);
    if (!hasLiveActivity(turn, options.showReasoningTraces)) return work;
    const final = getLiveFinalMessage(turn.assistantMessages);
    const live = entry.isLastTurn && options.working === true && !final;
    const fold: Extract<TimelineRow, { kind: 'turn-fold' }> = { kind: 'turn-fold', key: `fold:${turn.turnId}`, live, ...fields };
    const expansion = options.expandedTurns.get(turn.turnId);
    if (expansion === true) return [fold, ...work];
    const shownPartIds = new Set(getShownPages(turn.assistantMessages, final).map((part) => part.id));
    const noteIds = options.keepNotes
        ? new Set(turn.assistantMessages.flatMap((message) => message.parts.flatMap((part) => (part.type === 'text' ? [part.id] : []))))
        : null;
    let notes = 0;
    const isPinned = (row: TimelineRow, index: number): boolean => {
        if (row.kind !== 'turn-message') return false;
        if (final ? row.messageId === final.info.id : index === work.length - 1 && row.depth === 0) return true;
        const partIds = partIdsByRow.get(row) ?? [];
        if (partIds.some((id) => shownPartIds.has(id))) return true;
        const note = noteIds !== null && row.depth === 0 && partIds.length > 0 && partIds.every((id) => noteIds.has(id));
        if (note) notes += 1;
        return note;
    };
    const pinned = work.map(isPinned);
    const items: number[] = [];
    let item = -1;
    work.forEach((row, index) => {
        if (pinned[index]) {
            items.push(-1);
            return;
        }
        if (row.kind === 'ungrouped' || row.depth === 0) item += 1;
        items.push(item);
    });
    if (expansion === undefined && item + notes <= 0) return work;
    const heldIndex = work.findIndex((row, index) => items[index] >= 0 && heldKeys.includes(row.key));
    const heldItem = heldIndex >= 0 && items[heldIndex] >= 0 ? items[heldIndex] : item + 1;
    const firstShown = Math.min(heldItem, expansion === undefined && isWorkInView(entry) && !final ? item + 1 - WORK_ITEMS : item + 1);
    const shown = work.filter((_, index) => pinned[index] || items[index] >= firstShown);
    if (firstShown > 0 && firstShown <= item) fold.hiddenItems = firstShown;
    return [fold, ...shown];
};

const turnRows = (entry: TurnEntry, options: TimelineRowsOptions, heldKeys: readonly string[] = []): TimelineRow[] => {
    const sessionPrompt = options.superseded?.plan.sessionPrompts.has(entry.turn.turnId) === true;
    const fields = { entry, sessionPrompt, gapBelow: false, depth: 0 };
    const rows: TimelineRow[] = [{ kind: 'turn-head', key: entry.key, ...fields }, ...unifiedRows(entry, options, fields, heldKeys)];
    const last = rows[rows.length - 1];
    const next = entry.nextEntryFirstMessage;
    const lastMessage = last.kind === 'turn-message' ? entry.turn.assistantMessages.find((message) => message.info.id === last.messageId) : undefined;
    const endsWithLine = last.kind === 'turn-group' || last.kind === 'turn-fold' || (last.kind === 'turn-head' && entry.turn.userMessage.info.role !== 'user')
        || (lastMessage !== undefined && lastMessage.info.role === 'assistant' && lastMessage.info.error === undefined && visibleMessageParts(lastMessage, options.showReasoningTraces).length === 0);
    const lineFollows = next !== undefined && (next.info.role !== 'user' || options.superseded?.plan.sessionPrompts.has(next.info.id) === true);
    if (last.kind !== 'ungrouped' && !isHiddenUserMessage(next) && !(endsWithLine && lineFollows)) rows[rows.length - 1] = { ...last, gapBelow: true };
    return rows;
};

type SettledRows = {
    rows: TimelineRow[];
    expandedTurns: ReadonlyMap<string, boolean>;
    showReasoningTraces: boolean;
    keepNotes: boolean;
    sessionPrompt: boolean;
    nextIsSessionPrompt: boolean;
};

const settledRows = new WeakMap<TurnEntry, SettledRows>();

/**
 * Rows of a turn that is no longer worked on depend on nothing live, so a tool
 * arriving in the last turn does not walk the parts of every turn above it.
 */
const turnRowsOnce = (entry: TurnEntry, options: TimelineRowsOptions, heldKeys: readonly string[]): TimelineRow[] => {
    if (heldKeys.length > 0 || isWorkInView(entry)) return turnRows(entry, options, heldKeys);
    const { expandedTurns, showReasoningTraces, keepNotes = false } = options;
    const sessionPrompts = options.superseded?.plan.sessionPrompts;
    const sessionPrompt = sessionPrompts?.has(entry.turn.turnId) === true;
    const next = entry.nextEntryFirstMessage;
    const nextIsSessionPrompt = next !== undefined && sessionPrompts?.has(next.info.id) === true;
    const known = settledRows.get(entry);
    if (known && known.expandedTurns === expandedTurns && known.showReasoningTraces === showReasoningTraces && known.keepNotes === keepNotes
        && known.sessionPrompt === sessionPrompt && known.nextIsSessionPrompt === nextIsSessionPrompt) return known.rows;
    const rows = turnRows(entry, options, heldKeys);
    settledRows.set(entry, { rows, expandedTurns, showReasoningTraces, keepNotes, sessionPrompt, nextIsSessionPrompt });
    return rows;
};

const isSameSlice = (previous: MessageSlice | null, next: MessageSlice | null): boolean => (
    previous?.from?.partId === next?.from?.partId && previous?.from?.offset === next?.from?.offset
    && previous?.to?.partId === next?.to?.partId && previous?.to?.offset === next?.to?.offset
    && previous?.count === next?.count
);

const sameItems = <T,>(previous: readonly T[], next: readonly T[]): boolean => (
    previous.length === next.length && previous.every((item, index) => item === next[index])
);

const isSameRow = (previous: TimelineRow, next: TimelineRow): boolean => {
    if (previous.kind !== next.kind || previous.entry !== next.entry) return false;
    if (previous.kind === 'ungrouped' || next.kind === 'ungrouped') return true;
    if (previous.depth !== next.depth || previous.gapBelow !== next.gapBelow || previous.sessionPrompt !== next.sessionPrompt
        || !sameItems(previous.lineKeys ?? [], next.lineKeys ?? [])) return false;
    if (previous.kind === 'turn-message' && next.kind === 'turn-message') {
        return previous.messageId === next.messageId && previous.previewGroup === next.previewGroup
            && previous.rollingPreview === next.rollingPreview && isSameSlice(previous.slice, next.slice);
    }
    if (previous.kind === 'turn-line' && next.kind === 'turn-line') {
        return previous.open === next.open && previous.unread === next.unread && previous.wake === next.wake;
    }
    if (previous.kind === 'earlier-lines' && next.kind === 'earlier-lines') {
        return previous.open === next.open && sameItems(previous.hiddenTurnIds, next.hiddenTurnIds);
    }
    if (previous.kind === 'turn-fold' && next.kind === 'turn-fold') return previous.hiddenItems === next.hiddenItems && previous.live === next.live;
    if (previous.kind === 'turn-group' && next.kind === 'turn-group') {
        return previous.open === next.open && previous.preview === next.preview
            && previous.more?.hidden === next.more?.hidden && previous.more?.open === next.more?.open
            && sameItems(previous.parts, next.parts);
    }
    return true;
};

const VISIBLE_LINES = 7;

export const lineKey = (turnId: string): string => `line:${turnId}`;
const earlierLinesKey = (exchangeId: string): string => `earlier:${exchangeId}`;

const hiddenLines = ({ plan, folded }: SupersededTurns): Map<string, string[]> => {
    const lines = new Map<string, string[]>();
    for (const [turnId, { exchangeId }] of plan.superseded) {
        if (folded.has(turnId)) lines.set(exchangeId, [...(lines.get(exchangeId) ?? []), turnId]);
    }
    const hidden = new Map<string, string[]>();
    for (const [exchangeId, turnIds] of lines) {
        if (turnIds.length > VISIBLE_LINES + 1) hidden.set(exchangeId, turnIds.slice(0, turnIds.length - VISIBLE_LINES));
    }
    return hidden;
};

const lineRows = (entry: TurnEntry, rows: TimelineRow[], options: TimelineRowsOptions, superseded: SupersededTurns, hidden: ReadonlyMap<string, string[]>, hiddenGroups: Map<string, GroupRef[]>): TimelineRow[] => {
    const { turnId } = entry.turn;
    const line = superseded.plan.superseded.get(turnId);
    const head = rows[0];
    if (!line || !head || head.kind === 'ungrouped') return rows;
    const fields: TurnRowFields = { entry, sessionPrompt: head.sessionPrompt, gapBelow: false, depth: 0 };
    const { wake } = line;
    const groups = rows.flatMap((row) => (row.kind === 'turn-group' && !row.open ? [{ key: row.key, messageIds: row.messageIds }] : []));
    const hiddenTurnIds = hidden.get(line.exchangeId);
    const earlierGroups = hiddenGroups.get(line.exchangeId) ?? [];
    hiddenGroups.set(line.exchangeId, earlierGroups);
    const earlierOpen = options.expandedTurns.get(earlierLinesKey(line.exchangeId)) === true;
    const built: TimelineRow[] = wake ? [] : [head];
    if (hiddenTurnIds?.[0] === turnId) {
        built.push({ kind: 'earlier-lines', ...fields, key: earlierLinesKey(line.exchangeId), exchangeId: line.exchangeId, hiddenTurnIds, open: earlierOpen, groups: earlierGroups });
    }
    if (hiddenTurnIds?.includes(turnId) && !earlierOpen) {
        earlierGroups.push(...groups);
        return built;
    }
    const open = options.expandedTurns.get(lineKey(turnId)) === true;
    const unread = superseded.unreadSince !== undefined && (line.answeredAt ?? 0) > superseded.unreadSince;
    built.push({ kind: 'turn-line', ...fields, key: lineKey(turnId), open, unread, wake, groups });
    if (open) {
        for (const row of wake ? rows : rows.slice(1)) built.push(row.kind === 'ungrouped' ? row : {
            ...row, depth: row.depth + 1, lineKeys: [lineKey(turnId), ...(row.lineKeys ?? [])],
        });
    }
    return built;
};

export const buildTimelineRows = (
    entries: readonly TimelineEntry[],
    options: TimelineRowsOptions,
    previous: TimelineRow[],
): TimelineRow[] => {
    const previousByKey = new Map<string, TimelineRow>();
    for (const row of previous) previousByKey.set(row.key, row);
    const rows: TimelineRow[] = [];
    const { superseded } = options;
    const hidden = superseded ? hiddenLines(superseded) : new Map<string, string[]>();
    const hiddenGroups = new Map<string, GroupRef[]>();
    const heldKeys = (entry: TurnEntry): string[] => {
        const { turnId } = entry.turn;
        if (options.isTurnHeld?.(turnId) !== true) return [];
        return previous.flatMap((row) => (row.kind !== 'ungrouped' && row.kind !== 'turn-head' && row.kind !== 'turn-fold' && row.entry.turn.turnId === turnId ? [row.key] : []));
    };
    for (const entry of entries) {
        let built: TimelineRow[] = entry.kind === 'turn' ? turnRowsOnce(entry, options, heldKeys(entry)) : [{ kind: 'ungrouped', key: entry.key, entry }];
        if (superseded && entry.kind === 'turn' && superseded.folded.has(entry.turn.turnId)) built = lineRows(entry, built, options, superseded, hidden, hiddenGroups);
        for (const row of built) {
            const reusable = previousByKey.get(row.key);
            rows.push(reusable && (reusable === row || isSameRow(reusable, row)) ? reusable : row);
        }
    }
    const unchanged = rows.length === previous.length && rows.every((row, index) => row === previous[index]);
    return unchanged ? previous : rows;
};
