import { z } from 'zod';
import { binding } from '../../native.js';
import { createMessageId } from '../dispatch-results/message.js';
import { parseNodeKey } from '../nodes/paths.js';
import { shownId, storedId } from './names.js';
import { resumeWorker } from './workers.js';
import type * as API from '../../../contracts/lib/pools/messaging.js';

export { hasMessages, publicMessage } from '../../pool-messages.js';
export const pageInput: typeof API.pageInput = z.strictObject({
  after: z.number().int().nonnegative().default(0), limit: z.number().int().min(1).max(50).default(20),
});
export const messagePage = binding<typeof API.messagePage>('squadPool.messagePage');
export const readdressPending = binding<typeof API.readdressPending>('squadPool.readdressPending');
export const sendMessage = binding<typeof API.sendMessage>('squadPool.sendMessage');
export const messagePrompt = binding<typeof API.messagePrompt>('squadPool.messagePrompt');
export const peerPrompt = binding<typeof API.peerPrompt>('squadPool.peerPrompt');
export const markRouted = binding<typeof API.markRouted>('squadPool.markRouted');
export class PeerCheck {
  readonly node: string;
  constructor(node: string) { this.node = node; }
}
const ports = { PeerCheck, parseNodeKey, createMessageId, shownId, storedId, resumeWorker };
type PeerCall<F extends typeof API.peerMessage | typeof API.routeToLead | typeof API.appendTeamContext | typeof API.updateQuestion> =
  (dependencies: typeof ports, ...args: Parameters<F>) => ReturnType<F>;
const send = binding<PeerCall<typeof API.peerMessage>>('squadPool.peerMessage');
const route = binding<PeerCall<typeof API.routeToLead>>('squadPool.routeToLead');
const context = binding<PeerCall<typeof API.appendTeamContext>>('squadPool.appendTeamContext');
const question = binding<PeerCall<typeof API.updateQuestion>>('squadPool.updateQuestion');
export const peerMessage: typeof API.peerMessage = send.bind(null, ports);
export const routeToLead: typeof API.routeToLead = route.bind(null, ports);
export const appendTeamContext: typeof API.appendTeamContext = context.bind(null, ports);
export const updateQuestion: typeof API.updateQuestion = question.bind(null, ports);
export const updateReceipt = binding<typeof API.updateReceipt>('squadPool.updateReceipt');
