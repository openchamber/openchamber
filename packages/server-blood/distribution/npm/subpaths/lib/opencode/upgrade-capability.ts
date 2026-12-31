import { binding } from '../../native.js';
import type { resolveOpenCodeUpgradeCapability as Resolve } from '../../../contracts/lib/opencode/upgrade-capability.js';

export const resolveOpenCodeUpgradeCapability = binding<typeof Resolve>('core.upgrade');
