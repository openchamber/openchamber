import { binding } from '../../native.js';
import { sessionParentId } from '../session-lineage.js';
import type * as Wire from '../../../contracts/lib/event-stream/translate-v2.js';
export type { TranslatedEvent } from '../../../contracts/lib/event-stream/translate-v2.js';

const aborted = { name: 'MessageAbortedError', type: 'MessageAbortedError', message: 'The running turn was interrupted.' };
export const wireEventDirectory = binding<typeof Wire.wireEventDirectory>('core.wireDirectory');
const translate = binding<(payload: Parameters<typeof Wire.translateWireEvent>[0], parent: typeof sessionParentId, error: typeof aborted) =>
  ReturnType<typeof Wire.translateWireEvent>>('core.translate');
export const translateWireEvent: typeof Wire.translateWireEvent = payload => translate(payload, sessionParentId, aborted);
export const forwardTranslatedWireEvent: typeof Wire.forwardTranslatedWireEvent = (payload, handle) => {
  if (handle) for (const event of translateWireEvent(payload)) handle(event);
};
