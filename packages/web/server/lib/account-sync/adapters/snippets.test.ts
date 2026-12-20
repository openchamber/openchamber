import fs from 'node:fs/promises';
import path from 'node:path';

import { createGlobalSnippetFiles } from '../../snippets/snippets.js';
import { libraryAdapterTests } from '../test-support/library-tests.js';
import { createSnippetsAdapter } from './snippets.js';

libraryAdapterTests('snippets', 'global/fixture.md', (openCodeConfigDir) => {
  const files = createGlobalSnippetFiles(openCodeConfigDir);
  return {
    adapter: createSnippetsAdapter({ openCodeConfigDir }),
    write: async (value) => { files.importFile('fixture.md', () => Buffer.from(value)); },
    remove: async () => { files.importFile('fixture.md', () => null); },
    failRead: async () => {
      const folder = path.join(openCodeConfigDir, 'snippet');
      await fs.rename(folder, `${folder}.saved`);
      await fs.writeFile(folder, 'unreadable directory');
    },
  };
});
