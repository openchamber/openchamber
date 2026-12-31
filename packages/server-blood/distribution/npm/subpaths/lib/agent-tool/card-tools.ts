import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/agent-tool/card-tools.js';

export const cardTool: typeof API.cardTool = binding<typeof API.cardTool>('core.cardTool');
export const toolNamespaces: typeof API.toolNamespaces = binding<typeof API.toolNamespaces>('core.toolNamespaces');
