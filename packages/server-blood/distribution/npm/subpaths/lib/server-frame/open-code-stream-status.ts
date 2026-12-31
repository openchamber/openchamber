import { binding } from '../../native.js';
import type { onOpenCodeStreamStatus as Handler } from '../../../contracts/lib/server-frame/open-code-stream-status.js';

export const onOpenCodeStreamStatus = binding<typeof Handler>('http.streamStatus');
