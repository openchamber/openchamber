import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

import {
  MAX_COMMAND_LENGTH,
  MAX_VARIABLES,
  MAX_VARIABLE_VALUE_LENGTH,
  isVariableName,
} from './variables.js';
import type { EnvironmentVariables } from './variables.js';

const variableName = z.string().refine(isVariableName);
const variableValue = z.string().max(MAX_VARIABLE_VALUE_LENGTH);
const variablesSchema = z.record(variableName, variableValue)
  .refine((variables) => Object.keys(variables).length <= MAX_VARIABLES);
const commandSchema = z.string().trim().min(1).max(MAX_COMMAND_LENGTH);

const PROJECT_ID_PATTERN = /^(?!__proto__$)[A-Za-z0-9_-]{1,512}$/;
export const isProjectId = (value: string) => PROJECT_ID_PATTERN.test(value);

const projectEntrySchema = z.object({
  variables: variablesSchema.optional(),
  command: commandSchema.optional(),
  secrets: variablesSchema.optional(),
  agents: z.literal(false).optional(),
});

const storeSchema = z.object({
  version: z.literal(1),
  user: z.object({ variables: variablesSchema.optional(), secrets: variablesSchema.optional() }).optional(),
  projects: z.record(z.string().refine(isProjectId), projectEntrySchema).optional(),
});
type EnvironmentDocument = z.infer<typeof storeSchema>;
type StoredProject = z.infer<typeof projectEntrySchema>;
type StoredUser = NonNullable<EnvironmentDocument['user']>;

const variablesPatchSchema = z.record(variableName, z.union([variableValue, z.null()]));
const userPatchSchema = z.object({
  variables: variablesPatchSchema.optional(),
  secrets: variablesPatchSchema.optional(),
  onlyNewSecrets: z.boolean().optional(),
}).strict();
const projectPatchSchema = z.object({
  variables: variablesPatchSchema.optional(),
  command: z.union([z.literal(''), z.null(), commandSchema]).optional(),
  secrets: variablesPatchSchema.optional(),
  onlyNewSecrets: z.boolean().optional(),
  agents: z.boolean().optional(),
}).strict();

type UserPatch = z.infer<typeof userPatchSchema>;
type ProjectPatch = z.infer<typeof projectPatchSchema>;
type SyncVariable = { variable?: string | undefined; secret?: string | undefined };

export class EnvironmentStoreError extends Error {}

export class EnvironmentPatchError extends Error {}

export class EnvironmentConflictError extends Error {}

export class SecretExistsError extends Error {}

const SPACE_SECRETS_MESSAGE = 'Saved secrets are kept on the host; an isolated space cannot save them';

const ownValue = (record: EnvironmentVariables | undefined, key: string) => (record && Object.hasOwn(record, key) ? record[key] : undefined);

const parsePatch = <T extends z.ZodType>(schema: T) => z.unknown().transform((body): z.output<T> => {
  const result = schema.safeParse(body);
  const namesProto = ['variables', 'secrets'].some((field) => Object.hasOwn(Object(Object(body)[field]), '__proto__'));
  if (!result.success || namesProto) throw new EnvironmentPatchError('Invalid environment update');
  return result.data;
}).parse;

export const parseUserPatch = parsePatch(userPatchSchema);
export const parseProjectPatch = parsePatch(projectPatchSchema);

const applyVariablesPatch = (current: EnvironmentVariables | undefined, patch: z.infer<typeof variablesPatchSchema> | undefined) => {
  const next = { ...current };
  for (const [name, value] of Object.entries(patch ?? {})) {
    if (value === null) delete next[name];
    else next[name] = value;
  }
  if (Object.keys(next).length > MAX_VARIABLES) throw new EnvironmentPatchError(`At most ${MAX_VARIABLES} variables`);
  return next;
};

const applySecretsPatch = (current: EnvironmentVariables | undefined, patch: Pick<UserPatch, 'secrets' | 'onlyNewSecrets'>) => {
  if (patch.onlyNewSecrets) {
    const saved = Object.entries(patch.secrets ?? {}).filter(([name, value]) => value !== null && ownValue(current, name) !== undefined).map(([name]) => name);
    if (saved.length > 0) throw new SecretExistsError(`${saved.join(', ')} is already saved. Replace its value instead of adding it.`);
  }
  return applyVariablesPatch(current, patch.secrets);
};

const describeVariables = (variables: EnvironmentVariables | undefined) => Object.keys(variables ?? {}).sort();

const hasErrorCode = (value: unknown): value is { code: unknown } => value !== null
  && typeof value === 'object' && 'code' in value;

export type EnvironmentStore = ReturnType<typeof createEnvironmentStore>;

export const createEnvironmentStore = ({ filePath, savesSecrets = true, storageIdOf = (projectId: string) => projectId }: {
  filePath: string; savesSecrets?: boolean; storageIdOf?: (projectId: string) => string;
}) => {
  const assertSavesSecrets = (patch: { secrets?: unknown }) => {
    if (!savesSecrets && patch.secrets !== undefined) throw new EnvironmentPatchError(SPACE_SECRETS_MESSAGE);
  };

  let writeQueue: Promise<EnvironmentDocument | void> = Promise.resolve();
  let cached: EnvironmentDocument | null = null;
  const changes = new Set<(hint?: { origin: 'user' }) => void>();

  const read = () => {
    if (cached) return cached;
    cached = readFromDisk();
    return cached;
  };

  const readFromDisk = (): EnvironmentDocument => {
    let raw;
    try {
      raw = fs.readFileSync(filePath, 'utf8');
    } catch (error) {
      const code = hasErrorCode(error) ? error.code : undefined;
      if (code === 'ENOENT') return { version: 1 };
      throw new EnvironmentStoreError(`environment.json is unreadable: ${code ?? 'error'}`);
    }
    let parsed;
    try {
      parsed = storeSchema.safeParse(JSON.parse(raw));
    } catch {
      throw new EnvironmentStoreError('environment.json is not valid JSON');
    }
    if (!parsed.success) throw new EnvironmentStoreError('environment.json does not match the expected shape');
    return parsed.data;
  };

  const write = (document: EnvironmentDocument) => {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const temporaryPath = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(temporaryPath, `${JSON.stringify(document, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(temporaryPath, filePath);
    cached = document;
  };

  const mutate = (change: (document: EnvironmentDocument) => EnvironmentDocument, user = false) => {
    const run = writeQueue.then(() => {
      const current = readFromDisk();
      const next = change(current);
      if (next !== current) {
        write(next);
        for (const notify of changes) notify(user ? { origin: 'user' } : undefined);
      }
      return next;
    });
    writeQueue = run.catch(() => undefined);
    return run;
  };

  const userVariables = () => ({ ...(read().user?.variables ?? {}) });

  const userSecrets = () => ({ ...(read().user?.secrets ?? {}) });

  const storedEntry = (document: EnvironmentDocument, key: string) => (
    document.projects && Object.hasOwn(document.projects, key) ? document.projects[key] : undefined
  );
  const storedProject = (document: EnvironmentDocument, projectId: string) => storedEntry(document, storageIdOf(projectId));

  const projectEntry = (projectId: string) => {
    const entry = storedProject(read(), projectId);
    return {
      variables: { ...(entry?.variables ?? {}) },
      command: entry?.command ?? null,
      agents: entry?.agents !== false,
    };
  };

  const projectSecrets = (projectId: string) => ({ ...(storedProject(read(), projectId)?.secrets ?? {}) });

  const hasProjectEntries = () => Object.values(read().projects ?? {}).some((entry) => entry.variables !== undefined || entry.command !== undefined);

  const describeUserEntry = (user: StoredUser | undefined) => ({ names: describeVariables(user?.variables), secrets: describeVariables(user?.secrets) });

  const describeUser = () => describeUserEntry(read().user);

  const describeEntry = (entry: StoredProject | undefined) => ({
    names: describeVariables(entry?.variables),
    command: entry?.command ?? null,
    secrets: describeVariables(entry?.secrets),
    agents: entry?.agents !== false,
  });

  const describeProject = (projectId: string) => describeEntry(storedProject(read(), projectId));

  const patchUser = (document: EnvironmentDocument, patch: UserPatch): EnvironmentDocument => {
    const variables = applyVariablesPatch(document.user?.variables, patch.variables);
    const secrets = applySecretsPatch(document.user?.secrets, patch);
    const user: StoredUser = {};
    if (Object.keys(variables).length > 0) user.variables = variables;
    if (Object.keys(secrets).length > 0) user.secrets = secrets;
    const { user: _user, ...rest } = document;
    return Object.keys(user).length > 0 ? { ...rest, user } : rest;
  };

  const patchProject = (document: EnvironmentDocument, identity: string, patch: ProjectPatch): EnvironmentDocument => {
    const current = storedEntry(document, identity) ?? {};
    const variables = applyVariablesPatch(current.variables, patch.variables);
    const command = patch.command === undefined ? current.command : (patch.command || undefined);
    const secrets = applySecretsPatch(current.secrets, patch);
    const entry: StoredProject = {};
    if (Object.keys(variables).length > 0) entry.variables = variables;
    if (command) entry.command = command;
    if (Object.keys(secrets).length > 0) entry.secrets = secrets;
    if ((patch.agents ?? current.agents !== false) === false) entry.agents = false;
    return withEntry(document, identity, entry);
  };

  const withEntry = (document: EnvironmentDocument, key: string, entry: StoredProject): EnvironmentDocument => {
    const projects = { ...(document.projects ?? {}) };
    if (Object.keys(entry).length > 0) projects[key] = entry;
    else delete projects[key];
    const { projects: _projects, ...rest } = document;
    return Object.keys(projects).length > 0 ? { ...rest, projects } : rest;
  };

  const adoptProject = async (sourceKey: string, targetKey: string) => {
    if (sourceKey === targetKey || !storedEntry(read(), sourceKey)) return;
    await mutate((document) => {
      const source = storedEntry(document, sourceKey);
      if (!source) return document;
      const target = storedEntry(document, targetKey) ?? {};
      const entry: StoredProject = {};
      const variables = { ...source.variables, ...target.variables };
      const secrets = { ...source.secrets, ...target.secrets };
      if (Object.keys(variables).length > 0) entry.variables = variables;
      if (Object.keys(secrets).length > 0) entry.secrets = secrets;
      const command = target.command ?? source.command;
      if (command) entry.command = command;
      if ((target.agents ?? source.agents) === false) entry.agents = false;
      if (!projectEntrySchema.safeParse(entry).success) throw new EnvironmentPatchError('The joined project variables exceed the limits; they stay under the old project until there is room');
      return withEntry(withEntry(document, sourceKey, {}), targetKey, entry);
    });
  };

  const updateUser = async (body: z.input<typeof userPatchSchema>) => {
    const patch = parseUserPatch(body);
    assertSavesSecrets(patch);
    const next = await mutate((document) => patchUser(document, patch), true);
    return describeUserEntry(next.user);
  };

  const updateProject = async (projectId: string, body: z.input<typeof projectPatchSchema>) => {
    if (!isProjectId(projectId)) throw new EnvironmentPatchError('Invalid project id');
    const patch = parseProjectPatch(body);
    assertSavesSecrets(patch);
    const next = await mutate((document) => patchProject(document, storageIdOf(projectId), patch), true);
    return describeEntry(storedProject(next, projectId));
  };

  const removeSecrets = async (projectId: string | null, expected: { project: EnvironmentVariables; global: EnvironmentVariables }) => {
    if (projectId !== null && !isProjectId(projectId)) throw new EnvironmentPatchError('Invalid project id');
    assertSavesSecrets({ secrets: expected });
    await mutate((document) => {
      const projectSaved = projectId ? storedProject(document, projectId)?.secrets : undefined;
      const changed = [
        ...Object.entries(expected.project).filter(([env, value]) => ownValue(projectSaved, env) !== value),
        ...Object.entries(expected.global).filter(([env, value]) => ownValue(document.user?.secrets, env) !== value),
      ].map(([env]) => env);
      if (changed.length > 0) throw new EnvironmentConflictError(`${[...new Set(changed)].join(', ')} changed since it was shown`);
      const removal = (names: EnvironmentVariables) => Object.fromEntries(Object.keys(names).map((env) => [env, null]));
      let next = document;
      if (Object.keys(expected.global).length > 0) next = patchUser(next, { secrets: removal(expected.global) });
      if (projectId && Object.keys(expected.project).length > 0) next = patchProject(next, storageIdOf(projectId), { secrets: removal(expected.project) });
      return next;
    });
  };

  const readSyncEntries = () => {
    cached = readFromDisk();
    return { user: cached.user, projects: cached.projects };
  };

  const importVariable = async <Result>(
    identity: string | null, name: string,
    change: (current: SyncVariable | null) => { result: Result; next?: SyncVariable | null },
  ) => {
    if (!isVariableName(name) || (identity !== null && !isProjectId(identity))) throw new EnvironmentPatchError('Invalid environment key');
    let outcome: { result: Result } | undefined;
    await mutate((document) => {
      const entry = identity === null ? document.user : storedEntry(document, identity);
      const variable = ownValue(entry?.variables, name);
      const secret = ownValue(entry?.secrets, name);
      const current: SyncVariable = {};
      if (variable !== undefined) current.variable = variable;
      if (secret !== undefined) current.secret = secret;
      const decision = change(Object.keys(current).length ? current : null);
      outcome = decision;
      if (decision.next === undefined) return document;
      const input: UserPatch = { variables: { [name]: decision.next?.variable ?? null } };
      if (secret !== undefined || decision.next?.secret !== undefined) input.secrets = { [name]: decision.next?.secret ?? null };
      const patch = parseUserPatch(input);
      assertSavesSecrets(patch);
      if (identity === null) return patchUser(document, patch);
      return patchProject(document, identity, patch);
    });
    if (!outcome) throw new EnvironmentStoreError('Environment import did not run');
    return outcome.result;
  };
  const subscribeChanges = (notify: (hint?: { origin: 'user' }) => void) => {
    changes.add(notify);
    return () => { changes.delete(notify); };
  };
  return { savesSecrets, userVariables, userSecrets, projectEntry, projectSecrets, hasProjectEntries, describeUser, describeProject, updateUser,
    updateProject, removeSecrets, adoptProject, readSyncEntries, importVariable, subscribeChanges };
};
