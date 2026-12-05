import { z } from 'zod';

import { runtimeFetch } from '@/lib/runtime-fetch';

import { accountKeysListSchema } from './storage';

const BASE = '/api/openchamber-account';

const signInActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('source-control'), provider: z.string(), instance: z.string().nullable() }),
  z.object({ type: z.literal('linear') }),
  z.object({ type: z.literal('claude-cli') }),
  z.object({ type: z.literal('opencode'), integrationId: z.string(), methodId: z.string().optional() }),
]);
export type SignInAction = z.infer<typeof signInActionSchema>;

const missingSignInSchema = z.object({
  provider: z.string(),
  account: z.string(),
  label: z.string(),
  instance: z.string().nullable(),
  method: z.string().optional(),
  devices: z.array(z.string()),
  action: signInActionSchema,
});
export type MissingSignIn = z.infer<typeof missingSignInSchema>;

const missingSignInsSchema = z.object({ logins: z.array(missingSignInSchema) });

export type SignInSuggestion = MissingSignIn & { machines: string[]; unnamedMachines: number };

const readJson = async <Schema extends z.ZodType>(route: string, schema: Schema): Promise<z.output<Schema>> => {
  const response = await runtimeFetch(`${BASE}${route}`, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`${route} answered ${response.status}`);
  return schema.parse(await response.json());
};

const deviceNames = async (): Promise<Map<string, string>> => {
  const { accounts } = await readJson('/keys', accountKeysListSchema);
  return new Map(accounts.flatMap(({ devices }) => devices.flatMap(({ id, name }) => (name ? [[id, name] as const] : []))));
};

export const fetchSignInSuggestions = async (): Promise<SignInSuggestion[] | null> => {
  try {
    const { logins } = await readJson('/sign-ins', missingSignInsSchema);
    if (logins.length === 0) return [];
    const names = await deviceNames().catch(() => new Map<string, string>());
    return logins.map((login) => {
      const machines = login.devices.flatMap((id) => names.get(id) ?? []);
      return { ...login, machines, unnamedMachines: login.devices.length - machines.length };
    });
  } catch {
    return null;
  }
};
