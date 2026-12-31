import { binding } from './native.js';
import type * as API from '../contracts/lib/pools/messaging.js';

export const publicMessage: typeof API.publicMessage = binding<typeof API.publicMessage>('pools.publicMessage');
export const hasMessages: typeof API.hasMessages = binding<typeof API.hasMessages>('pools.hasMessages');
