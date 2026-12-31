import { binding } from '../../native.js';
import type { readWorkSettings as Read } from '../../../contracts/lib/session-work/settings.js';

export const readWorkSettings = binding<typeof Read>('core.workSettings');
