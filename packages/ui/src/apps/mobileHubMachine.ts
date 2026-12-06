import type { Machine } from '@/lib/locations/nodes-api';

const LOOPBACK = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/i;

export type PhoneConnectTarget = { kind: 'address'; url: string; label: string } | { kind: 'pairing'; label: string };

export const phoneConnectTarget = (machine: Machine): PhoneConnectTarget => {
  const url = machine.routes.flatMap((route) => {
    if (route.kind !== 'direct' || !route.url) return [];
    try {
      return LOOPBACK.test(new URL(route.url).hostname) ? [] : [route.url];
    } catch {
      return [];
    }
  })[0];
  return url ? { kind: 'address', url, label: machine.name } : { kind: 'pairing', label: machine.name };
};
