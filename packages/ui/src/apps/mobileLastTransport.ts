import { z } from 'zod';

const MOBILE_LAST_TRANSPORT_STORAGE_KEY = 'openchamber.mobile.lastTransport.v1';
const lastTransportSchema = z.enum(['direct', 'relay']);
type TransportKind = z.infer<typeof lastTransportSchema>;

export const readLastTransports = (): Map<string, TransportKind> => {
  const transports = new Map<string, TransportKind>();
  if (typeof window === 'undefined') return transports;
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(MOBILE_LAST_TRANSPORT_STORAGE_KEY) || '{}');
    if (!parsed || typeof parsed !== 'object') return transports;
    for (const [runtimeKey, value] of Object.entries(parsed)) {
      const kind = lastTransportSchema.safeParse(value);
      if (kind.success) transports.set(runtimeKey, kind.data);
    }
  } catch {
    return transports;
  }
  return transports;
};

export const writeLastTransport = (runtimeKey: string, kind: TransportKind | null): void => {
  const next = readLastTransports();
  if (kind) next.set(runtimeKey, kind);
  else next.delete(runtimeKey);
  try {
    window.localStorage.setItem(MOBILE_LAST_TRANSPORT_STORAGE_KEY, JSON.stringify(Object.fromEntries(next)));
  } catch {
    return;
  }
};
