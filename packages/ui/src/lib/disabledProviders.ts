import { z } from 'zod';

import { runtimeFetch } from '@/lib/runtime-fetch';

const disabledProvidersSchema = z.object({ providers: z.array(z.string()), enterpriseMode: z.boolean().optional() });
const errorSchema = z.object({ error: z.string().min(1) });

export const fetchDisabledProviderState = async (directory?: string | null, signal?: AbortSignal) => {
  const response = await runtimeFetch('/api/provider/disabled', { directory, signal });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Could not read disabled providers (${response.status})`);
  return disabledProvidersSchema.parse(await response.json());
};

export const fetchDisabledProviders = async () => (await fetchDisabledProviderState())?.providers ?? null;

export const setProviderDisabled = async (providerId: string, disabled: boolean, directory?: string | null): Promise<string[]> => {
  const response = await runtimeFetch(`/api/provider/${encodeURIComponent(providerId)}/disabled`, {
    directory,
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ disabled }),
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const failure = errorSchema.safeParse(payload);
    throw new Error(failure.success ? failure.data.error : `Could not update the provider (${response.status})`);
  }
  return disabledProvidersSchema.parse(payload).providers;
};
