
import { z } from 'zod';
import type {
  TrackerAPI,
  TrackerAuthOrigin,
  TrackerAuthStart,
  TrackerAuthStatus,
  TrackerConnectResult,
  TrackerCommentCreateInput,
  TrackerCommentCreateResult,
  TrackerDescriptor,
  TrackerItemResult,
  TrackerListOptions,
  TrackerListResult,
  TrackerMappingResult,
  TrackerMappingWrite,
  TrackerPreferences,
  TrackerProviderId,
  TrackerSavedFiltersResult,
  TrackerSessionStatusPostInput,
  TrackerSessionStatusPostResult,
  TrackerStatesResult,
  TrackerStateUpdateInput,
} from '@openchamber/ui/lib/api/types';
import { trackerDescriptorListSchema } from '@openchamber/ui/lib/trackers/descriptor';
import { runtimeFetch } from '@openchamber/ui/lib/runtime-fetch';
import { getRuntimeKey } from '@openchamber/ui/lib/runtime-switch';
import { BUILT_IN_LINEAR_TRACKER, createLegacyLinearTrackerAPI } from './trackers-legacy-linear';
import {
  authStartSchema,
  authStatusSchema,
  commentResultSchema,
  itemResultSchema,
  listResultSchema,
  mappingResultSchema,
  preferencesSchema,
  savedFiltersResultSchema,
  sessionStatusResultSchema,
  connectResultOf,
  failureOf,
  requestJson,
  statesResultSchema,
  type TrackerFetch,
  type TrackerRequest,
} from './trackers-schemas';

export { BUILT_IN_LINEAR_TRACKER } from './trackers-legacy-linear';

const providersResponseSchema = z.object({ providers: z.array(z.unknown()) });

const isJsonContentType = (value: string | null): boolean => {
  const type = value?.split(';')[0]?.trim().toLowerCase() ?? '';
  return type === 'application/json' || type.endsWith('+json');
};

type Wire = { kind: 'tracker'; descriptors: TrackerDescriptor[] } | { kind: 'legacy-linear' };


async function readWire(fetch: TrackerFetch): Promise<Wire> {
  const response = await fetch('/api/tracker/providers?patterns=full', { headers: { Accept: 'application/json' } });
  if (response.status === 404) return { kind: 'legacy-linear' };
  if (!response.ok) throw await failureOf(response, 'Failed to load trackers');




  if (!isJsonContentType(response.headers.get('content-type'))) return { kind: 'legacy-linear' };
  const listed = providersResponseSchema.parse(await response.json().catch(() => null)).providers;
  const descriptors = trackerDescriptorListSchema.parse(listed);
  if (listed.length > 0 && descriptors.length === 0) {
    throw new Error('Trackers response contained no readable tracker');
  }
  return { kind: 'tracker', descriptors };
}

const trackerPath = (provider: TrackerProviderId, path: string): string => `/api/tracker/${encodeURIComponent(provider)}${path}`;

export const createWebTrackerAPI = ({
  fetch = runtimeFetch,
  runtimeKey = getRuntimeKey,
}: { fetch?: TrackerFetch; runtimeKey?: () => string } = {}): TrackerAPI => {
  const legacy = createLegacyLinearTrackerAPI(fetch);





  let wire: { runtimeKey: string; request: Promise<Wire> } | null = null;
  const readWireOnce = (): Promise<Wire> => {
    const request = readWire(fetch);
    const entry = { runtimeKey: runtimeKey(), request };
    wire = entry;
    request.catch(() => {
      if (wire === entry) wire = null;
    });
    return request;
  };
  const onLegacyWire = async (): Promise<boolean> => {
    const held = wire?.runtimeKey === runtimeKey() ? wire.request : null;
    return (await (held ?? readWireOnce())).kind === 'legacy-linear';
  };

  const call = <T>(provider: TrackerProviderId, path: string, request: TrackerRequest, schema: z.ZodType<T>, failure: string) => (
    requestJson(fetch, trackerPath(provider, path), request, schema, failure)
  );
  const GET = { method: 'GET' } as const;

  const listQuery = (options: TrackerListOptions | undefined): string => {
    const params = new URLSearchParams();
    const set = (key: string, value: string | null | undefined) => {
      const trimmed = value?.trim();
      if (trimmed) params.set(key, trimmed);
    };
    const setOpaque = (key: string, value: string | null | undefined) => {
      if (value !== undefined && value !== null && value !== '') params.set(key, value);
    };
    set('query', options?.query);
    set('cursor', options?.cursor);
    set('state', options?.state);
    set('people', options?.people);
    set('priority', options?.priority);
    set('containerId', options?.containerId);
    setOpaque('savedFilter', options?.savedFilter);
    setOpaque('account', options?.account);
    set('instance', options?.instance);
    const query = params.toString();
    return query ? `?${query}` : '';
  };

  return {
    async providers(): Promise<TrackerDescriptor[]> {
      const answer = await readWireOnce();
      return answer.kind === 'legacy-linear' ? [BUILT_IN_LINEAR_TRACKER] : answer.descriptors;
    },

    async authStatus(provider): Promise<TrackerAuthStatus> {
      if (await onLegacyWire()) return legacy.authStatus(provider);
      return call(provider, '/auth/status', GET, authStatusSchema, 'Failed to load tracker status');
    },

    async authStart(provider, origin?: TrackerAuthOrigin, options?: { instance?: string; accountId?: string }): Promise<TrackerAuthStart> {
      if (await onLegacyWire()) return legacy.authStart(provider, origin);
      const body = { origin, instance: options?.instance || undefined, accountId: options?.accountId || undefined };
      return call(provider, '/auth/start', { method: 'POST', body: JSON.stringify(body) }, authStartSchema, 'Failed to start tracker sign-in');
    },

    async authCancel(provider, attempt): Promise<void> {
      if (await onLegacyWire()) return legacy.authCancel(provider, attempt);
      await call(provider, '/auth/cancel', { method: 'POST', body: JSON.stringify({ attempt }) }, z.unknown(), 'Failed to cancel tracker sign-in');
    },

    async authConnectToken(provider, input): Promise<TrackerConnectResult> {
      if (await onLegacyWire()) return legacy.authConnectToken(provider, input);
      try {
        const response = await fetch(trackerPath(provider, '/auth/token'), {
          method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(input),
        });
        return await connectResultOf(response);
      } catch {
        return { ok: false, code: 'failed', message: null };
      }
    },

    async authSaveOAuthClient(provider, input): Promise<TrackerConnectResult> {
      if (await onLegacyWire()) return legacy.authSaveOAuthClient(provider, input);
      try {
        const response = await fetch(trackerPath(provider, '/auth/oauth-client'), {
          method: 'PUT', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(input),
        });
        return await connectResultOf(response);
      } catch {
        return { ok: false, code: 'failed', message: null };
      }
    },

    async authDisconnect(provider): Promise<{ removed: boolean }> {
      if (await onLegacyWire()) return legacy.authDisconnect(provider);
      return call(provider, '/auth', { method: 'DELETE' }, z.object({ removed: z.boolean().catch(false) }), 'Failed to disconnect tracker')
        .then(({ removed }) => ({ removed }));
    },

    async authActivate(provider, accountId): Promise<TrackerAuthStatus> {
      if (await onLegacyWire()) return legacy.authActivate(provider, accountId);
      return call(provider, '/auth/activate', { method: 'POST', body: JSON.stringify({ accountId }) }, authStatusSchema, 'Failed to switch tracker account');
    },

    async list(provider, options): Promise<TrackerListResult> {
      if (await onLegacyWire()) return legacy.list(provider, options);
      return call(provider, `/items/list${listQuery(options)}`, GET, listResultSchema, 'Failed to load tracker items');
    },

    async refreshListReads(provider): Promise<void> {
      if (await onLegacyWire()) return legacy.refreshListReads(provider);
      await call(provider, '/read-cache/refresh?scope=lists', { method: 'POST' }, z.unknown(), 'Failed to refresh tracker lists');
    },

    async refreshItemReads(provider, identifier): Promise<void> {
      if (await onLegacyWire()) return legacy.refreshItemReads(provider, identifier);
      await call(provider, `/read-cache/refresh?${new URLSearchParams({ scope: 'item', identifier }).toString()}`, { method: 'POST' }, z.unknown(), 'Failed to refresh tracker item');
    },

    async get(provider, id, instance): Promise<TrackerItemResult> {
      if (await onLegacyWire()) return legacy.get(provider, id);
      const params = new URLSearchParams({ id });
      if (instance) params.set('instance', instance);
      return call(provider, `/items/get?${params.toString()}`, GET, itemResultSchema, 'Failed to load tracker item');
    },

    async states(provider, containerId, instance): Promise<TrackerStatesResult> {
      if (await onLegacyWire()) return legacy.states(provider, containerId);
      const params = new URLSearchParams({ containerId });
      if (instance) params.set('instance', instance);
      return call(provider, `/states?${params.toString()}`, GET, statesResultSchema, 'Failed to load workflow states');
    },

    async savedFilters(provider, account): Promise<TrackerSavedFiltersResult> {
      if (await onLegacyWire()) return legacy.savedFilters(provider);
      const query = account ? `?${new URLSearchParams({ account }).toString()}` : '';
      return call(provider, `/filters${query}`, GET, savedFiltersResultSchema, 'Failed to load tracker filters');
    },

    async updateState(provider, input: TrackerStateUpdateInput): Promise<TrackerItemResult> {
      if (await onLegacyWire()) return legacy.updateState(provider, input);
      const body: TrackerStateUpdateInput = { id: input.id, stateId: input.stateId };
      if (input.instance) body.instance = input.instance;
      return call(provider, '/items/update', { method: 'POST', body: JSON.stringify(body) }, itemResultSchema, 'Failed to update tracker item');
    },

    async commentCreate(provider, input: TrackerCommentCreateInput): Promise<TrackerCommentCreateResult> {
      if (await onLegacyWire()) return legacy.commentCreate(provider, input);
      const body = { identifier: input.identifier, body: input.body, account: input.account ?? null };
      return call(provider, '/comments', { method: 'POST', body: JSON.stringify(input.instance ? { ...body, instance: input.instance } : body) }, commentResultSchema, 'Failed to post tracker comment');
    },

    async mappingGet(provider): Promise<TrackerMappingResult> {
      if (await onLegacyWire()) return legacy.mappingGet(provider);
      return call(provider, '/mapping', GET, mappingResultSchema, 'Failed to load project mapping');
    },

    async mappingSet(provider, mapping: TrackerMappingWrite): Promise<TrackerMappingResult> {
      if (await onLegacyWire()) return legacy.mappingSet(provider, mapping);
      return call(
        provider,
        '/mapping',
        { method: 'PUT', body: JSON.stringify({ defaultProjectPath: mapping.defaultProjectPath, containerProjectPaths: mapping.containerProjectPaths }) },
        mappingResultSchema,
        'Failed to save project mapping',
      );
    },

    async sessionStatusPost(provider, input: TrackerSessionStatusPostInput): Promise<TrackerSessionStatusPostResult> {
      if (await onLegacyWire()) return legacy.sessionStatusPost(provider, input);
      return call(provider, '/session-status', {
        method: 'POST',
        body: JSON.stringify({ kind: input.kind, sessionId: input.sessionId, identifier: input.identifier, instance: input.instance, sessionOrigin: input.sessionOrigin }),
      }, sessionStatusResultSchema, 'Failed to post session status');
    },

    async preferencesGet(provider): Promise<TrackerPreferences> {
      if (await onLegacyWire()) return legacy.preferencesGet(provider);
      return call(provider, '/preferences', GET, preferencesSchema, 'Failed to load tracker preferences');
    },

    async preferencesSet(provider, preferences: TrackerPreferences): Promise<TrackerPreferences> {
      if (await onLegacyWire()) return legacy.preferencesSet(provider, preferences);
      return call(provider, '/preferences', { method: 'PUT', body: JSON.stringify({ sessionComments: preferences.sessionComments }) }, preferencesSchema, 'Failed to save tracker preferences');
    },
  };
};

