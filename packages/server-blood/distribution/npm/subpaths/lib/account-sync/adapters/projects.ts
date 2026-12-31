import path from 'node:path';
import { z } from 'zod';
import { logicalKeyComponents } from '@openchamber/account-core';
import { binding } from '../../../native.js';
import { projectPathFromId } from '../../projects/project-id.js';
import { writeFileDurable } from '../state-store.js';
import { createLock, readOptionalFile } from './support.js';
import type { createProjectScopeBindings as Factory } from '../../../../contracts/lib/account-sync/adapters/projects.js';

export const projectScopeOf = (key: string) => logicalKeyComponents(key)[0] ?? '';
const schema = z.record(z.string(), z.string());
const bind = binding<(runtime: Parameters<typeof Factory>[0], saved: Record<string, string>, resolve: typeof projectPathFromId) =>
  { updated: boolean; scopes: Awaited<ReturnType<ReturnType<typeof Factory>['list']>> }>('account.projectBindings');
export const createProjectScopeBindings: typeof Factory = (runtime, dataDir, namespace) => {
  const file = path.join(dataDir, 'account-sync', `${namespace}-checkouts.json`);
  const serial = createLock();
  let saved: Record<string, string> | undefined;
  async function load() {
    if (saved) return saved;
    const bytes = await readOptionalFile(file);
    saved = bytes ? schema.parse(JSON.parse(Buffer.from(bytes).toString())) : {};
    return saved;
  }
  return {
    list: () => serial(async () => {
      const state = { ...await load() };
      const { updated, scopes } = bind(runtime, state, projectPathFromId);
      if (updated) {
        await writeFileDurable(file, JSON.stringify(state));
        saved = state;
      }
      return scopes;
    }),
    hasCheckout: dir => serial(async () => Object.values(await load()).some(id => projectPathFromId(id) === dir)),
    boundDirectory: scope => serial(async () => {
      const state = await load();
      return Object.hasOwn(state, scope) ? projectPathFromId(state[scope] ?? '') : null;
    }),
  };
};
