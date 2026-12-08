import type { SessionActivityOptions, SessionReadFetch } from '../opencode/session-activity.js';

type TriggerSource = Pick<SessionActivityOptions, 'buildOpenCodeUrl' | 'getOpenCodeAuthHeaders'> & {
  fetchImpl: SessionReadFetch;
  isSpace?: boolean;
};

export interface TriggerSourceDependencies extends Pick<TriggerSource, 'buildOpenCodeUrl' | 'getOpenCodeAuthHeaders'> {
  getSpacesHost?: () => {
    openCodeFetchFor: (spaceId: string) => TriggerSource['fetchImpl'];
    index: { claimedBy: (sessionId: string) => string | null };
  } | null;
  openRemoteFetch?: ((remoteKey: string) => TriggerSource['fetchImpl'] | null) | null;
}

export const createTriggerSource = ({
  buildOpenCodeUrl, getOpenCodeAuthHeaders, getSpacesHost = () => null, openRemoteFetch = null,
}: TriggerSourceDependencies) => {
  const hostSource: TriggerSource = { buildOpenCodeUrl, getOpenCodeAuthHeaders, fetchImpl: (...args) => fetch(...args) };
  const unreachableSpaceFetch = async () => { throw new Error('isolated spaces are off'); };
  const sourceFor = (spaceId: string | null): TriggerSource => (spaceId
    ? {
        buildOpenCodeUrl: (fetchPath) => `http://space${fetchPath}`,
        getOpenCodeAuthHeaders: () => ({}),
        fetchImpl: (spaceId.startsWith('node:') ? openRemoteFetch?.(spaceId) : getSpacesHost()?.openCodeFetchFor(spaceId)) ?? unreachableSpaceFetch,
        isSpace: true,
      }
    : hostSource);
  return { hostSource, sourceFor };
};
