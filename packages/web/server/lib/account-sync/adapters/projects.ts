import path from 'node:path';
import { logicalKeyComponents } from '@openchamber/account-core';
import { z } from 'zod';
import { projectPathFromId } from '../../projects/project-id.js';
import type { ProjectIdentityRuntime } from '../../project-identity/runtime.js';
import { writeFileDurable } from '../state-store.js';
import { createLock, readOptionalFile } from './support.js';

export const projectScopeOf = (key: string) => logicalKeyComponents(key)[0] ?? '';

const availableProjects = (runtime: ProjectIdentityRuntime) => {
  const scopes = new Map<string, { id: string; directory: string }>();
  const ambiguous = new Set<string>();
  for (const id of runtime.projectIds()) {
    const directory = projectPathFromId(id);
    if (!directory) continue;
    const scope = runtime.storageIdOf(id);
    if (scopes.has(scope)) ambiguous.add(scope);
    scopes.set(scope, { id, directory });
  }
  for (const scope of ambiguous) scopes.delete(scope);
  return scopes;
};

const bindingsSchema = z.record(z.string(), z.string());
type CheckoutBindings = z.infer<typeof bindingsSchema>;

export const createProjectScopeBindings = (runtime: ProjectIdentityRuntime, dataDir: string, namespace: string) => {
  const file = path.join(dataDir, 'account-sync', `${namespace}-checkouts.json`);
  const lock = createLock();
  let saved: CheckoutBindings | null = null;
  const load = async () => {
    if (saved) return saved;
    const raw = await readOptionalFile(file);
    saved = raw ? bindingsSchema.parse(JSON.parse(Buffer.from(raw).toString('utf8'))) : {};
    return saved;
  };
  const list = () => lock(async () => {
    const bindings = { ...await load() };
    const scopes = availableProjects(runtime);
    let updated = false;
    for (const [scope, project] of scopes) {
      if (!Object.hasOwn(bindings, scope)) {
        Object.defineProperty(bindings, scope, { value: project.id, enumerable: true });
        updated = true;
      } else if (bindings[scope] !== project.id) scopes.delete(scope);
    }
    if (updated) {
      await writeFileDurable(file, JSON.stringify(bindings));
      saved = bindings;
    }
    return scopes;
  });
  const hasCheckout = (directory: string) => lock(async () =>
    Object.values(await load()).some((id) => projectPathFromId(id) === directory));
  const boundDirectory = (scope: string) => lock(async () => {
    const bindings = await load();
    return Object.hasOwn(bindings, scope) ? projectPathFromId(bindings[scope] ?? '') : null;
  });
  return { list, hasCheckout, boundDirectory };
};
