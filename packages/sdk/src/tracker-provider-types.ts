import type { SourceControlJson, SourceControlJsonObject, SourceControlProviderError, TRACKER_PROVIDER_WIRE_VERSION, TrackerProviderMethod } from './service-providers.ts';
import type { TrackerProviderPriority } from './tracker-provider-items.ts';

export type TrackerProviderAccount = { id: string; login: string | null };

export type TrackerProviderSession = {
  instance: string;
  handle: string;
  account: TrackerProviderAccount | null;
};

/** `auth.status` carries no instance for a tracker whose server the user would type: the service answers the one it is signed into. */
export type TrackerProviderStatusSession = Omit<TrackerProviderSession, 'instance'> & { instance: string | null };

export type TrackerProviderInputs = {
  'auth.probe': Record<string, never>;
  'auth.verify': Record<string, never>;
  'auth.status': Record<string, never>;
  'items.list': {
    query?: string;
    cursor?: string;
    state: string;
    people: 'any' | 'me' | 'created';
    priority: 'all' | TrackerProviderPriority;
    containerId: string | null;
    savedFilter?: string | null;
  };
  'items.get': { id: string };
  'items.updateState': { id: string; stateId: string };
  'items.liveSummaries': { identifiers: string[] };
  'states.list': { containerId: string };
  'containers.list': Record<string, never>;
  'filters.list': Record<string, never>;
  'comments.create': { identifier: string; body: string };
};

type TrackerProviderRequestOf<M extends TrackerProviderMethod, S> = {
  v: typeof TRACKER_PROVIDER_WIRE_VERSION;
  requestId: string;
  method: M;
  provider: string;
  session: S;
  input: SourceControlJsonObject;
};

export type TrackerProviderRequest =
  | TrackerProviderRequestOf<Exclude<TrackerProviderMethod, 'auth.status'>, TrackerProviderSession>
  | TrackerProviderRequestOf<'auth.status', TrackerProviderStatusSession>;

export type TrackerProviderError = SourceControlProviderError;
export type TrackerProviderResult =
  | { ok: true; data: SourceControlJson; health?: import('./tracker-provider-health.ts').TrackerProviderHealth }
  | { ok: false; error: TrackerProviderError };
