import { z } from 'zod';
import { readConfig } from './opencodeConfig';
import { isRecord, toProviderEntity } from './opencode-config-v2';
import { resolveMoonshotBalanceTarget } from '../../web/server/lib/quota/providers/kimi-windows.js';

const moonshotBalanceSchema = z.object({
  data: z.object({
    available_balance: z.number().finite(),
  }).optional(),
});

const nonEmptyStringSchema = z.string().trim().min(1);

const readConfiguredBaseUrl = (alias: string): string | null => {
  try {
    const config = readConfig();
    for (const sectionKey of ['providers', 'provider'] as const) {
      const section = config[sectionKey];
      if (!isRecord(section)) continue;
      const parsed = nonEmptyStringSchema.safeParse(toProviderEntity(section[alias]).settings?.baseURL);
      if (parsed.success) return parsed.data;
    }
    return null;
  } catch {
    return null;
  }
};

export const fetchMoonshotBalanceLabel = async (
  alias: string,
  apiKey: string,
  fetchImpl: (url: string, options: RequestInit) => Promise<Response>,
  signal: AbortSignal,
): Promise<string | null> => {
  try {
    const target = resolveMoonshotBalanceTarget(alias, readConfiguredBaseUrl(alias));
    const response = await fetchImpl(target.url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
      signal,
    });
    if (!response.ok) return null;
    const parsed = moonshotBalanceSchema.safeParse(await response.json());
    const balance = parsed.success ? parsed.data.data?.available_balance : undefined;
    if (balance === undefined) return null;
    return `${target.currencySymbol}${balance.toFixed(2)}`;
  } catch {
    return null;
  }
};
