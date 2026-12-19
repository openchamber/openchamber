import { askingTitle, blockQuestions, NO_EXTENSION_BLOCKS, parseUiBlock } from '../../uiBlocks/catalog';
import { judgeReplyBlock, type ReplyBlockSource, type ReplyBlockVerdict, type ReplyCatalog } from '../../uiBlocks/replyBlocks';
import type { DecisionScan, ScanSnapshot, ScanStatus } from './scan';

export type OpenPagesSource =
  | { status: 'unavailable' | 'loading' | 'failed' }
  | { status: 'loaded'; open: readonly string[] };

export type DecisionRow =
  | { kind: 'block'; id: string; messageId: string; title: string | null }
  | { kind: 'page'; id: string; callID: string; messageId: string | null; title: string | null; state: 'found' | 'hidden' | 'locating' | 'not-found' };

export type DecisionList = {
  rows: DecisionRow[];
  scan: ScanStatus;
  rechecking: boolean;
  failed: boolean;
  checking: boolean;
  unknown: boolean;
  pages: OpenPagesSource['status'];
  none: boolean;
};

export type VerdictCache = WeakMap<ReplyCatalog, Map<string, ReplyBlockVerdict>>;

const scanCaches = new WeakMap<DecisionScan, VerdictCache>();
export const verdictCacheOf = (scan: DecisionScan): VerdictCache => {
  let cache = scanCaches.get(scan);
  if (!cache) scanCaches.set(scan, cache = new WeakMap());
  return cache;
};

const verdictFor = (verdicts: VerdictCache, catalog: ReplyCatalog, block: ReplyBlockSource): ReplyBlockVerdict => {
  let known = verdicts.get(catalog);
  if (!known) verdicts.set(catalog, known = new Map());
  let verdict = known.get(block.code);
  if (!verdict) known.set(block.code, verdict = judgeReplyBlock(block, catalog));
  return verdict;
};

const answerKey = (record: { messageId: string; block: string }): string => `${record.messageId}\u0000${record.block}`;

const pageUiTitle = (ui: string, catalog: ReplyCatalog): string | null => {
  const blocks = catalog.state === 'ready' ? catalog.blocks : NO_EXTENSION_BLOCKS;
  const parsed = parseUiBlock(ui, true, true, blocks);
  return parsed.kind === 'ready' ? askingTitle(parsed.root, blocks) ?? blockQuestions(parsed.root)[0] ?? null : null;
};

const hiddenIds = (scan: ScanSnapshot): ReadonlySet<string> => {
  if (scan.revertId === undefined) return new Set();
  const boundary = scan.messages.findIndex((message) => message.id === scan.revertId);
  if (boundary < 0) return scan.status === 'complete' ? new Set() : new Set(scan.messages.map((message) => message.id));
  return new Set(scan.messages.slice(boundary).map((message) => message.id));
};

export function listDecisions(
  scan: ScanSnapshot,
  source: OpenPagesSource,
  catalog: ReplyCatalog,
  verdicts: VerdictCache = new WeakMap(),
): DecisionList {
  const hidden = hiddenIds(scan);
  const delivered = new Set(scan.messages.map((message) => message.id));
  const answered = new Set<string>();
  for (const message of scan.messages) if (!hidden.has(message.id) && message.answer) answered.add(answerKey(message.answer));
  for (const { id, record } of scan.inboxAnswers) if (!delivered.has(id)) answered.add(answerKey(record));
  const open = new Set(source.status === 'loaded' ? source.open : []);
  const located = new Set<string>();
  const rows: DecisionRow[] = [];
  let checking = false;
  let unknown = false;
  for (const message of scan.messages) {
    const isHidden = hidden.has(message.id);
    if (message.trailing && !isHidden) checking = true;
    message.items.forEach((item, index) => {
      if (item.type === 'page') {
        const { callID, title, ui } = item.page;
        if (!open.has(callID) || located.has(callID)) return;
        located.add(callID);
        rows.push({
          kind: 'page', id: `page:${callID}`, callID, messageId: message.id,
          title: title || (ui ? pageUiTitle(ui, catalog) : null), state: isHidden ? 'hidden' : 'found',
        });
        return;
      }
      if (isHidden || answered.has(answerKey({ messageId: message.id, block: item.block.key }))) return;
      const verdict = verdictFor(verdicts, catalog, item.block);
      if (verdict.kind === 'checking') checking = true;
      else if (verdict.kind === 'unknown') unknown = true;
      else if (verdict.kind === 'asks') {
        if (scan.inbox === 'ok') rows.push({ kind: 'block', id: `block:${message.id}:${index}`, messageId: message.id, title: verdict.title });
        else unknown = true;
      }
    });
  }
  for (const callID of open) {
    if (!located.has(callID)) {
      rows.push({
        kind: 'page', id: `page:${callID}`, callID, messageId: null, title: null,
        state: scan.status === 'complete' ? 'not-found' : 'locating',
      });
    }
  }
  const failed = scan.status === 'error' || scan.refreshFailed || scan.inbox === 'failed';
  const settled = scan.status === 'complete' && !scan.rechecking && !failed && !checking && !unknown;
  return {
    rows, scan: scan.status, rechecking: scan.rechecking, failed, checking, unknown, pages: source.status,
    none: settled && rows.length === 0 && source.status !== 'loading' && source.status !== 'failed',
  };
}
