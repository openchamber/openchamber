import fs from 'node:fs/promises';
import path from 'node:path';

import { createMagicPromptRuntime } from '../../magic-prompts/runtime.js';
import { libraryAdapterTests } from '../test-support/library-tests.js';
import { createMagicPromptsAdapter } from './magic-prompts.js';

libraryAdapterTests('magic-prompts', 'overrides', (dataDir) => {
  const filePath = path.join(dataDir, 'magic-prompts.json');
  const runtime = createMagicPromptRuntime({ fsPromises: fs, path, filePath });
  return {
    adapter: createMagicPromptsAdapter({ dataDir, magicPromptRuntime: runtime }),
    write: async (value) => { await runtime.setOverride('fixture.instructions', value); },
    remove: async () => { await runtime.resetAllOverrides(); },
    failRead: () => fs.writeFile(filePath, '{"overrides":false}'),
  };
});
