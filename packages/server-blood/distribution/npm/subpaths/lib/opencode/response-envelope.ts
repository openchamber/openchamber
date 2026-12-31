import { binding } from '../../native.js';
import type { unwrapOpenCodeResponse as Unwrap } from '../../../contracts/lib/opencode/response-envelope.js';

export const unwrapOpenCodeResponse = binding<typeof Unwrap>('core.unwrap');
