import type { RemoteClientRecord } from '@/lib/api/types';

export const deviceNamesOf = (clients: readonly Pick<RemoteClientRecord, 'id' | 'label'>[]) => {
  const seen = new Map<string, number>();
  const names = new Map<string, string>();
  for (const client of clients) {
    const count = (seen.get(client.label) ?? 0) + 1;
    seen.set(client.label, count);
    names.set(client.id, count === 1 ? client.label : `${client.label} (${count})`);
  }
  return names;
};
