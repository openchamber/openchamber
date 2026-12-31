import { binding } from '../../native.js';

type Descriptor = { presentation?: { instances?: { allowLoopbackHttp?: boolean } } };
type Providers = { list?: () => readonly Descriptor[] };
const loopback = binding<(host: string) => boolean>('git.isLoopback');
export const isLoopbackHost = (host?: string | null) => loopback(String(host ?? '').toLowerCase());
export const descriptorAllowsLoopbackHttp = (descriptor?: Descriptor | null) =>
  descriptor?.presentation?.instances?.allowLoopbackHttp === true;
export const loopbackHttpPermitted = (host: string, providers?: Providers | null) =>
  isLoopbackHost(host) && Boolean(providers?.list?.().some(descriptorAllowsLoopbackHttp));
