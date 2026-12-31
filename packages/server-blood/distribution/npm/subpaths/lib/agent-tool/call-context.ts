import { binding } from '../../native.js';
import type { callContext as Context } from '../../../contracts/lib/agent-tool/call-context.js';

export const callContext = binding<typeof Context>('core.callContext');
