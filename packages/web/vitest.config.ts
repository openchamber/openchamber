import path from 'node:path';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { configDefaults, defineConfig } from 'vitest/config';
import WeightedShards from './test/weighted-shards.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const maxWorkers = Math.max(1, Math.min(4, availableParallelism() - 1));

export default defineConfig({
  resolve: {
    alias: [
      { find: 'bun:test', replacement: path.resolve(here, './test/bun-test-shim.ts') },
      { find: '@openchamber/account-core', replacement: path.resolve(here, '../account-core/src/index.ts') },
      { find: '@openchamber/sdk/schemas', replacement: path.resolve(here, '../sdk/src/schemas.ts') },
      { find: '@openchamber/sdk/ui', replacement: path.resolve(here, '../sdk/src/ui/index.ts') },
      { find: '@openchamber/sdk', replacement: path.resolve(here, '../sdk/src/index.ts') },
      { find: '@openchamber/ui', replacement: path.resolve(here, '../ui/src') },
      { find: '@web', replacement: path.resolve(here, './src') },
      { find: /^@\//, replacement: `${path.resolve(here, '../ui/src')}/` },
    ],
  },
  test: {
    maxWorkers,
    sequence: { sequencer: WeightedShards },
    include: [...configDefaults.include, '../ui/src/**/*.vitest.tsx'],
    exclude: [...configDefaults.exclude, 'opencode-server/**/*.test.mjs'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    globalSetup: ['./test/temporary-directory.ts'],
    setupFiles: ['./test/isolated-data-dir.ts', './test/isolated-git-config.ts'],
    env: {
      OPENCHAMBER_ENTERPRISE_MODE: '',
      DO_NOT_TRACK: '',
      OPENCHAMBER_RELAY_URL: '',
      OPENCHAMBER_ACCOUNT_API_URL: 'http://127.0.0.1:9',
      OPENCHAMBER_ACCOUNT_RELAY_URL: '',
      OPENCHAMBER_AGENT_TOOL_URL: '',
      OPENCHAMBER_AGENT_TOOL_TOKEN: '',
      OPENCHAMBER_JEV_URL: '',
      OPENCHAMBER_JEV_MODEL: '',
      OPENCHAMBER_JEV_API_KEY: '',
      OPENCHAMBER_JEV_FORMAT: '',
      OPENCODE_DISABLE_CLAUDE_CODE: '',
      OPENCODE_DISABLE_CLAUDE_CODE_SKILLS: '',
    },
  },
});
