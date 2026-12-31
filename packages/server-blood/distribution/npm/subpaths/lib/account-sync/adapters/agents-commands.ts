import path from 'node:path';
import { createFileTreeAdapter } from './support.js';
import type { createAgentCommandAdapters as Factory } from '../../../../contracts/lib/account-sync/adapters/agents-commands.js';

export const createAgentCommandAdapters: typeof Factory = ({ openCodeConfigDir }) => {
  const root = (name: string) => path.join(openCodeConfigDir, name);
  const markdown = (namespace: string, ...fallbacks: string[]) => createFileTreeAdapter({
    namespace, root: root(namespace), alternateRoots: fallbacks.map(root),
    keyPrefix: ['global'], include: name => name.endsWith('.md'),
  });
  return [markdown('agents', 'agent', 'modes', 'mode'), markdown('commands', 'command')];
};
