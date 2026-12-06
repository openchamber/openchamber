import { z } from 'zod';

import { OpenChamberControlError } from '../openchamber-control/error.js';
import { isString } from '../shared/guards.js';
import type { ContactChoiceInput, createSharePagesRuntime } from './runtime.js';

type Runtime = Pick<ReturnType<typeof createSharePagesRuntime>, 'getGroup' | 'chooseContact'>;
type Page = Awaited<ReturnType<Runtime['getGroup']>>;

export const MAX_BUNDLED_ITEMS = 20;

export const bundledItemsSchema = z.array(z.object({ callId: z.string().min(1), recipientId: z.string().min(1) })).max(MAX_BUNDLED_ITEMS);

export type BundledItem = z.infer<typeof bundledItemsSchema>[number];

const BUNDLED_ACTIONS = new Set(['send-anyway', 'compared']);

const safetyCodeChanged = () => new OpenChamberControlError('A safety code changed meanwhile; compare the new one', 409, { code: 'safety_code_changed' });

export const chooseContactBundle = async (runtime: Runtime, sessionId: string | undefined, items: BundledItem[], { action, accountId, root }: ContactChoiceInput) => {
  if (!isString(action) || !BUNDLED_ACTIONS.has(action)) throw new OpenChamberControlError('Only send-anyway and compared go to several pages at once', 400);
  if (!isString(accountId) || !isString(root)) throw new OpenChamberControlError('accountId and root of the safety code the person saw are required', 400);
  if (new Set(items.map((item) => `${item.callId}\n${item.recipientId}`)).size !== items.length) throw new OpenChamberControlError('A page is listed twice', 400);
  const pages = new Map<string, Page>();
  for (const item of items) {
    const page = pages.get(item.callId) ?? await runtime.getGroup(sessionId, item.callId);
    pages.set(item.callId, page);
    const recipient = page.recipients.find((entry) => entry.recipientId === item.recipientId);
    if (!recipient) throw new OpenChamberControlError('Recipient not found', 404);
    const confirm = recipient.status === 'confirm' ? recipient.confirm : null;
    if (!confirm || confirm.accountId !== accountId || confirm.root !== root) throw safetyCodeChanged();
    if (confirm.reason !== 'first-contact') {
      throw new OpenChamberControlError('Their keys changed: compare the new safety code on each page', 409, { code: 'compare_required' });
    }
  }
  const results: { callId: string; page: Page }[] = [];
  for (const item of items) {
    results.push({ callId: item.callId, page: await runtime.chooseContact(sessionId, item.callId, item.recipientId, { action, accountId, root }) });
  }
  return { pages: results };
};
