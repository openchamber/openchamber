import { z } from 'zod';
import { getActiveRelayTunnel } from '@/lib/relay/runtime-tunnel';
import { findSideRelay, sendOverSideRelay, type SideRelay } from '@/lib/relay/side-relay';
import { runtimeFetch, type RuntimeFetchOptions } from '@/lib/runtime-fetch';
import { getRuntimeUrlResolver } from '@/lib/runtime-url';


export const ENVIRONMENT_VARIABLE_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

const userEnvironmentSchema = z.object({
  names: z.array(z.string()),
  secrets: z.array(z.string()).default([]),
  canSaveSecrets: z.boolean().optional(),
});

const commandStatusSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('applied'), count: z.number() }),
  z.object({ state: z.literal('failed'), reason: z.string(), exitCode: z.number().nullable().optional() }),
]);

const projectEnvironmentSchema = z.object({
  names: z.array(z.string()),
  command: z.string().nullable(),
  secrets: z.array(z.string()).default([]),
  agents: z.boolean().default(true),
  status: commandStatusSchema.nullable(),
  canSaveSecrets: z.boolean().optional(),
});

const claudeSignInSchema = z.object({ command: z.string().nullable(), shell: z.literal('powershell').optional() });

export type SecretRoute = () => boolean;

type OnRoute<T> = T & { secretRoute: SecretRoute; sideRelay: SideRelay | null };

export type UserEnvironment = OnRoute<z.infer<typeof userEnvironmentSchema>>;
export type ProjectEnvironment = OnRoute<z.infer<typeof projectEnvironmentSchema>>;
export type EnvironmentCommandStatus = z.infer<typeof commandStatusSchema>;

export type SecretSaveRoute = { secretRoute: SecretRoute; sideRelay: SideRelay | null };

export type EnvironmentVariablesPatch = Record<string, string | null>;

class SecretExistsError extends Error {}

export const isSecretExists = (error: unknown): boolean => error instanceof SecretExistsError;

const failureSchema = z.object({ error: z.string(), code: z.string().optional() });

const readJson = async <T>(response: Response, schema: z.ZodType<T>, failure: string): Promise<T> => {
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const refusal = failureSchema.safeParse(body).data;
    if (refusal?.code === 'secret_exists') throw new SecretExistsError(refusal.error);
    throw new Error(refusal?.error ?? `${failure}: ${response.status}`);
  }
  return schema.parse(await response.json());
};

export const captureSecretRoute = (): SecretRoute => {
  const resolver = getRuntimeUrlResolver();
  const relay = getActiveRelayTunnel();
  return () => resolver === getRuntimeUrlResolver() && relay === getActiveRelayTunnel();
};

const readWithRoute = async <T extends { canSaveSecrets?: boolean }>(request: () => Promise<Response>, schema: z.ZodType<T>, failure: string): Promise<OnRoute<T>> => {
  const secretRoute = captureSecretRoute();
  const environment = await readJson(await request(), schema, failure);
  return { ...environment, secretRoute, sideRelay: environment.canSaveSecrets === false ? await findSideRelay() : null };
};

export const isSecretRouteChange = (error: unknown): boolean => error instanceof DOMException && error.name === 'AbortError';

export type EnvironmentUpdate = { variables?: EnvironmentVariablesPatch; command?: string | null; secrets?: EnvironmentVariablesPatch; onlyNewSecrets?: boolean; agents?: boolean };

export const secretUpdate = (name: string, value: string, entry: 'add' | 'replace') => ({ secrets: { [name]: value }, onlyNewSecrets: entry === 'add' });

const jsonHeaders = { 'Content-Type': 'application/json', Accept: 'application/json' };

const carriesSecret = (update: EnvironmentUpdate) => Object.values(update.secrets ?? {}).some((value) => value !== null);

const RELAY_SAVE_DEADLINE_MS = 64_000;

const putRequest = (update: EnvironmentUpdate, secretRoute: SecretRoute): RuntimeFetchOptions => {
  const request: RuntimeFetchOptions = { method: 'PUT', headers: jsonHeaders, body: JSON.stringify(update) };
  if (carriesSecret(update)) {
    request.isCurrentVisit = secretRoute;
    request.redirect = 'error';
  }
  return request;
};

const putEnvironment = async <T extends { canSaveSecrets?: boolean }>(path: string, update: EnvironmentUpdate, { secretRoute, sideRelay }: SecretSaveRoute, schema: z.ZodType<T>, failure: string): Promise<OnRoute<T>> => {
  if (sideRelay?.kind !== 'relay' || !carriesSecret(update)) return readWithRoute(() => runtimeFetch(path, putRequest(update, secretRoute)), schema, failure);
  if (!secretRoute()) throw new DOMException('The connection changed before the request was sent.', 'AbortError');
  const response = await sendOverSideRelay(sideRelay, path, { method: 'PUT', headers: jsonHeaders, body: JSON.stringify(update) }, RELAY_SAVE_DEADLINE_MS);
  return { ...(await readJson(response, schema, failure)), canSaveSecrets: false, secretRoute, sideRelay };
};

const projectPath = (projectId: string): string => `/api/environment/projects/${encodeURIComponent(projectId)}`;

export const fetchUserEnvironment = async (): Promise<UserEnvironment> => readWithRoute(
  () => runtimeFetch('/api/environment', { headers: { Accept: 'application/json' } }),
  userEnvironmentSchema,
  'Failed to read environment variables',
);

export const updateUserEnvironment = async (update: Pick<EnvironmentUpdate, 'variables' | 'secrets' | 'onlyNewSecrets'>, route: SecretSaveRoute): Promise<UserEnvironment> => putEnvironment(
  '/api/environment',
  update,
  route,
  userEnvironmentSchema,
  'Failed to save environment variables',
);

export const fetchProjectEnvironment = async (projectId: string): Promise<ProjectEnvironment> => readWithRoute(
  () => runtimeFetch(projectPath(projectId), { headers: { Accept: 'application/json' } }),
  projectEnvironmentSchema,
  'Failed to read project environment',
);

export const updateProjectEnvironment = async (
  projectId: string,
  patch: EnvironmentUpdate,
  route: SecretSaveRoute,
): Promise<ProjectEnvironment> => putEnvironment(
  projectPath(projectId),
  patch,
  route,
  projectEnvironmentSchema,
  'Failed to save project environment',
);

export const reloadProjectEnvironment = async (projectId: string): Promise<ProjectEnvironment> => readWithRoute(
  () => runtimeFetch(`${projectPath(projectId)}/reload`, { method: 'POST', headers: jsonHeaders }),
  projectEnvironmentSchema,
  'Failed to run the environment command',
);

export const fetchClaudeSignIn = async (home: string | null) => readJson(
  await runtimeFetch('/api/environment/claude-sign-in', { headers: { Accept: 'application/json' }, query: home === null ? {} : { home } }),
  claudeSignInSchema,
  'Failed to read the Claude sign-in command',
);
