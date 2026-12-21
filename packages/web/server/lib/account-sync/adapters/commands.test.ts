import fs from 'node:fs/promises';
import path from 'node:path';

import { writeFixtureFile } from '../test-support/library-fixture.js';
import { libraryAdapterTests } from '../test-support/library-tests.js';
import { createAgentCommandAdapters } from './agents-commands.js';

libraryAdapterTests('commands', 'global/fixture.md', (root) => {
  const folder = path.join(root, 'command');
  const file = path.join(folder, 'fixture.md');
  const [ , adapter] = createAgentCommandAdapters({ openCodeConfigDir: root });
  return {
    adapter,
    write: async (value) => {
      const current = path.join(root, 'commands', 'fixture.md');
      const target = await fs.stat(current).then(() => current, () => file);
      await writeFixtureFile(target, value);
    },
    remove: async () => {
      const current = path.join(root, 'commands', 'fixture.md');
      const target = await fs.stat(current).then(() => current, () => file);
      await fs.unlink(target);
    },
    failRead: async () => { await fs.rename(folder, `${folder}.saved`); await fs.writeFile(folder, 'unreadable directory'); },
  };
});
