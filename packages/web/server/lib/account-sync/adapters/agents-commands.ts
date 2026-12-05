import path from 'node:path';

import type { SyncAdapter } from '../contracts.js';
import type { AccountSyncServices } from './services.js';
import { createFileTreeAdapter } from './support.js';

export const createAgentCommandAdapters = ({ openCodeConfigDir }: Pick<AccountSyncServices, 'openCodeConfigDir'>): [SyncAdapter, SyncAdapter] => {
  const markdown = (namespace: string, legacy: string[]) => createFileTreeAdapter({
    namespace,
    root: path.join(openCodeConfigDir, namespace),
    alternateRoots: legacy.map((name) => path.join(openCodeConfigDir, name)),
    keyPrefix: ['global'],
    include: (file) => file.endsWith('.md'),
  });
  return [markdown('agents', ['agent', 'modes', 'mode']), markdown('commands', ['command'])];
};
