import { isOpencodeNotFound, OpencodeApiError, type MessagePage, type PendingInboxMessage } from '@/lib/opencode/client';
import type { Message, Part } from '@/lib/opencode/model';
import { afterDelay } from '@/lib/timing/afterDelay';
import { readReplyAnswerRecord, type ReplyAnswerRecord } from '../../uiBlocks/replyAnswer';
import { replyBlocksIn, type ReplyBlockSource } from '../../uiBlocks/replyBlocks';
import type { LiveUpdate } from './live';
import { pagesIn, type ShownPage } from './pages';

const SCAN_PASS_PAGES = 5;
const HEAD_COALESCE_MS = 200;
export const SCAN_FIRST_PAGE = 200;

type Item = { info: Message; parts: readonly Part[] };

export type ScanDeps = {
  readPage: (cursor: string | undefined, signal: AbortSignal) => Promise<MessagePage>;
  readMessage: (messageId: string, signal: AbortSignal) => Promise<Item>;
  readInbox: (signal: AbortSignal) => Promise<readonly PendingInboxMessage[]>;
  ready: () => Promise<void>;
};

type ScannedItem = { type: 'block'; block: ReplyBlockSource } | { type: 'page'; page: ShownPage };

export type ScannedMessage = {
  id: string;
  answer: ReplyAnswerRecord | null;
  items: readonly ScannedItem[];
  trailing: boolean;
};

export type ScanStatus = 'scanning' | 'incomplete' | 'complete' | 'error';

export type ScanSnapshot = {
  status: ScanStatus;
  rechecking: boolean;
  inbox: 'unread' | 'ok' | 'failed';
  messages: readonly ScannedMessage[];
  inboxAnswers: readonly { id: string; record: ReplyAnswerRecord }[];
  revertId: string | undefined;
  refreshFailed: boolean;
};

const scanMessage = (item: Item): ScannedMessage => {
  const { info, parts } = item;
  const items: ScannedItem[] = [];
  let trailing = false;
  if (info.role === 'assistant') {
    for (const part of parts) {
      if (part.type === 'text') {
        const found = replyBlocksIn(part.text);
        if (part.time?.end !== undefined) items.push(...found.map((block) => ({ type: 'block' as const, block })));
        else if (found.length > 0) trailing = true;
      } else items.push(...pagesIn(part).map((page) => ({ type: 'page' as const, page })));
    }
  }
  return { id: info.id, answer: readReplyAnswerRecord(info), items, trailing };
};

type InboxRead = { serial: number } & ({ ok: true; answers: { id: string; record: ReplyAnswerRecord }[] } | { ok: false });

class LostPositionError extends Error {}

export class DecisionScan {
  private generation = 0;
  private disposed = false;
  private readonly listeners = new Set<() => void>();
  private messages: ScannedMessage[] = [];
  private kept: ScannedMessage[] | null = null;
  private status: ScanStatus = 'scanning';
  private inbox: ScanSnapshot['inbox'] = 'unread';
  private inboxAnswers: { id: string; record: ReplyAnswerRecord }[] = [];
  private cursor: string | undefined;
  private seen = new Set<string>();
  private anchor: string | undefined;
  private started = false;
  private running = false;
  private restartPending = false;
  private headRead: Promise<void> | null = null;
  private headDirty = false;
  private cancelHeadTimer: (() => void) | null = null;
  private refreshFailed = false;
  private lostPosition = false;
  private readonly lifetime = new AbortController();
  private liveOrder: readonly string[] = [];
  private readonly live = new Map<string, LiveUpdate['changed'][number]>();
  private inboxDirty = false;
  private inboxReading = false;
  private cancelInboxTimer: (() => void) | null = null;
  private inboxSerial = 0;
  private appliedInbox = 0;
  private snapshot: ScanSnapshot;

  constructor(private readonly deps: ScanDeps, private revertId: string | undefined) {
    this.snapshot = this.build();
  }

  getSnapshot = (): ScanSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  get isDisposed(): boolean {
    return this.disposed;
  }

  start(drop = false): void {
    if (this.disposed) return;
    this.generation += 1;
    this.kept = drop ? null : this.kept ?? (this.started ? this.messages : null);
    this.messages = [];
    if (drop) {
      this.inbox = 'unread';
      this.inboxAnswers = [];
    }
    this.cursor = undefined;
    this.seen = new Set();
    this.anchor = undefined;
    this.started = false;
    this.lostPosition = false;
    this.headDirty = false;
    this.cancelHeadTimer?.();
    this.cancelHeadTimer = null;
    this.refreshFailed = false;
    this.status = 'scanning';
    if (this.running) {
      this.restartPending = true;
      this.publish();
      return;
    }
    void this.run(this.generation);
  }

  setRevert(messageId: string | undefined): void {
    if (messageId === this.revertId) return;
    this.revertId = messageId;
    this.start(true);
  }

  more(): void {
    if (this.running || this.disposed || this.status === 'complete') return;
    if (!this.started || this.lostPosition) {
      this.start();
      return;
    }
    void this.run(this.generation);
  }

  retry(): void {
    if (this.status === 'error') this.more();
    if (this.refreshFailed || this.inbox === 'failed') this.refresh();
  }

  refresh(): void {
    if (this.disposed) return;
    this.headDirty = true;
    if (this.started && this.headRead === null && this.cancelHeadTimer === null) this.reread(this.generation);
  }

  applyLive(update: LiveUpdate): void {
    if (this.disposed) return;
    this.liveOrder = update.order;
    for (const record of update.changed) this.live.set(record.info.id, record);
    if (update.inbox) this.inboxDirty = true;
    this.flushLive();
  }

  dispose(): void {
    this.disposed = true;
    this.generation += 1;
    this.lifetime.abort();
    this.cancelInboxTimer?.();
    this.cancelInboxTimer = null;
    this.live.clear();
    this.cancelHeadTimer?.();
    this.cancelHeadTimer = null;
    this.listeners.clear();
    this.messages = [];
    this.kept = null;
    this.inboxAnswers = [];
    this.snapshot = this.build();
  }

  private build(): ScanSnapshot {
    return {
      status: this.status,
      rechecking: this.kept !== null,
      inbox: this.inbox,
      messages: this.kept ?? this.messages,
      inboxAnswers: this.inboxAnswers,
      revertId: this.revertId,
      refreshFailed: this.refreshFailed,
    };
  }

  private publish(): void {
    this.snapshot = this.build();
    for (const listener of [...this.listeners]) listener();
  }

  private async readInbox(): Promise<InboxRead> {
    const serial = ++this.inboxSerial;
    try {
      const items = await this.deps.readInbox(this.lifetime.signal);
      return {
        serial,
        ok: true,
        answers: items.flatMap((item) => {
          const record = readReplyAnswerRecord(item.info);
          return record ? [{ id: item.info.id, record }] : [];
        }),
      };
    } catch {
      return { serial, ok: false };
    }
  }

  private applyInbox(read: InboxRead): void {
    if (read.serial < this.appliedInbox) return;
    this.appliedInbox = read.serial;
    this.inbox = read.ok ? 'ok' : 'failed';
    this.inboxAnswers = read.ok ? read.answers : [];
  }

  private stale(generation: number): boolean {
    if (generation === this.generation) return false;
    this.running = false;
    if (this.restartPending && !this.disposed) {
      this.restartPending = false;
      void this.run(this.generation);
    }
    return true;
  }

  private followUpHeadRead(generation: number): void {
    if (!this.started || !this.headDirty || this.disposed || generation !== this.generation) return;
    this.cancelHeadTimer = afterDelay(HEAD_COALESCE_MS, () => {
      this.cancelHeadTimer = null;
      if (generation === this.generation && this.headDirty && this.headRead === null) this.reread(generation);
    });
  }

  private async run(generation: number): Promise<void> {
    this.running = true;
    this.status = 'scanning';
    this.publish();
    try {
      await this.deps.ready();
      if (this.stale(generation)) return;
      for (let pages = 0; pages < SCAN_PASS_PAGES; pages += 1) {
        const first = !this.started;
        let inbox: InboxRead | null = null;
        if (first) {
          if (this.headRead) {
            await this.headRead;
            if (this.stale(generation)) return;
          }
          this.headDirty = false;
          this.live.clear();
          this.inboxDirty = false;
          inbox = await this.readInbox();
          if (this.stale(generation)) return;
        }
        const page = await this.deps.readPage(first ? undefined : this.cursor, this.lifetime.signal);
        if (this.stale(generation)) return;
        const { next } = page.cursor;
        if (next !== undefined && (!next || this.seen.has(next) || page.items.length === 0)) {
          throw new LostPositionError('Session history pagination made no progress');
        }
        if (next === undefined && page.items.length === 0 && this.anchor) {
          await this.deps.readMessage(this.anchor, this.lifetime.signal).catch((error) => {
            throw isOpencodeNotFound(error) ? new LostPositionError('The last message read is gone') : error;
          });
          if (this.stale(generation)) return;
        }
        const chunk = page.items.map(scanMessage).reverse();
        this.messages = first ? chunk : [...chunk, ...this.messages];
        this.started = true;
        if (inbox) {
          this.applyInbox(inbox);
          this.followUpHeadRead(generation);
        }
        if (first) this.flushLive();
        if (next === undefined) {
          this.finish('complete');
          return;
        }
        this.seen.add(next);
        this.cursor = next;
        this.anchor = page.items.at(-1)?.info.id;
        this.publish();
      }
      this.finish('incomplete');
    } catch (error) {
      if (this.stale(generation)) return;
      this.lostPosition = error instanceof LostPositionError || (error instanceof OpencodeApiError && error.tag === 'InvalidCursorError');
      this.status = 'error';
      this.running = false;
      this.publish();
    }
  }

  private finish(status: 'complete' | 'incomplete'): void {
    this.kept = null;
    this.status = status;
    this.running = false;
    this.publish();
  }

  private reread(generation: number): void {
    this.headDirty = false;
    const read = this.readHead(generation).finally(() => {
      if (this.headRead === read) this.headRead = null;
      this.followUpHeadRead(this.generation);
      this.flushLive();
    });
    this.headRead = read;
  }

  private async readHead(generation: number): Promise<void> {
    try {
      const inbox = await this.readInbox();
      if (generation !== this.generation) return;
      const page = await this.deps.readPage(undefined, this.lifetime.signal);
      if (generation !== this.generation) return;
      this.applyInbox(inbox);
      if (!this.merge(page)) {
        this.start();
        return;
      }
      this.refreshFailed = false;
      this.publish();
    } catch {
      if (generation !== this.generation) return;
      this.refreshFailed = true;
      this.publish();
    }
  }

  private flushLive(): void {
    if (this.disposed || !this.started || this.headRead) return;
    if (this.live.size > 0) {
      const records = [...this.live.values()];
      this.live.clear();
      if (!this.mergeLive(records)) {
        this.refresh();
        return;
      }
      this.publish();
    }
    this.rereadInbox();
  }

  private mergeLive(records: LiveUpdate['changed'][number][]): boolean {
    const merged = [...this.messages];
    const places = new Map(this.liveOrder.map((id, index) => [id, index]));
    records.sort((left, right) => (places.get(left.info.id) ?? 0) - (places.get(right.info.id) ?? 0));
    for (const { info, parts } of records) {
      const index = merged.findIndex((message) => message.id === info.id);
      if (index >= 0) {
        if (parts || info.role !== 'assistant') merged[index] = scanMessage({ info, parts: parts ?? [] });
        continue;
      }
      const at = this.placeOf(info.id, places, merged);
      if (at === null) return false;
      if (at >= 0) merged.splice(at, 0, scanMessage({ info, parts: parts ?? [] }));
    }
    this.messages = merged;
    return true;
  }

  private placeOf(id: string, places: ReadonlyMap<string, number>, merged: readonly ScannedMessage[]): number | null {
    const place = places.get(id);
    if (place === undefined) return null;
    if (merged.length === 0) return this.status === 'complete' ? 0 : null;
    const before = merged.reduce((last, message, index) => ((places.get(message.id) ?? Infinity) < place ? index : last), -1);
    if (before >= 0) return before + 1;
    return places.has(merged[0].id) ? -1 : null;
  }

  private rereadInbox(): void {
    if (!this.inboxDirty || this.inboxReading || this.cancelInboxTimer) return;
    this.inboxDirty = false;
    this.inboxReading = true;
    const { generation } = this;
    void this.readInbox().then((read) => {
      this.inboxReading = false;
      if (this.disposed) return;
      if (generation === this.generation) this.settleInbox(read);
      if (!this.inboxDirty) return;
      this.cancelInboxTimer = afterDelay(HEAD_COALESCE_MS, () => {
        this.cancelInboxTimer = null;
        this.flushLive();
      });
    });
  }

  private settleInbox(read: InboxRead): void {
    if (read.ok) {
      const held = new Set([...read.answers.map((answer) => answer.id), ...this.messages.map((message) => message.id)]);
      if (this.inboxAnswers.some((answer) => !held.has(answer.id))) {
        this.refresh();
        return;
      }
    }
    this.applyInbox(read);
    this.publish();
  }

  private merge(page: MessagePage): boolean {
    const wholeHistory = page.cursor.next === undefined;
    if (wholeHistory && this.running) return false;
    const known = new Map(this.messages.map((message, index) => [message.id, index]));
    const overlap = page.items.map((item) => known.get(item.info.id)).filter((index) => index !== undefined);
    if (!wholeHistory && overlap.length === 0) return false;
    const chunk = page.items.map(scanMessage).reverse();
    if (wholeHistory) {
      this.messages = chunk;
      this.status = 'complete';
      return true;
    }
    this.messages = [...this.messages.slice(0, Math.min(...overlap)), ...chunk];
    return true;
  }
}
