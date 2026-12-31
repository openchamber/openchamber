import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/opencode/machine-mcp.js';

export const publicMachineMcp = binding<typeof API.publicMachineMcp>('core.machineMcp');
export const machineMcpUpdate = binding<typeof API.machineMcpUpdate>('core.updateMcp');
