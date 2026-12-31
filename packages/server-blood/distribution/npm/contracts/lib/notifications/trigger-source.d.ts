import type { SessionActivityOptions, SessionReadFetch } from '../opencode/session-activity.js';
type TriggerSource = Pick<SessionActivityOptions, 'buildOpenCodeUrl' | 'getOpenCodeAuthHeaders' | 'knownWalkLink'> & {
    fetchImpl: SessionReadFetch;
    isSpace?: boolean;
    projectNameOf?: (directory: string) => Promise<string>;
    machineNameOf?: () => Promise<string>;
};
export interface TriggerSourceDependencies extends Pick<TriggerSource, 'buildOpenCodeUrl' | 'getOpenCodeAuthHeaders' | 'knownWalkLink'> {
    getSpacesHost?: () => {
        openCodeFetchFor: (spaceId: string) => TriggerSource['fetchImpl'];
        index: {
            claimedBy: (sessionId: string) => string | null;
        };
    } | null;
    openRemoteFetch?: ((remoteKey: string) => TriggerSource['fetchImpl'] | null) | null;
    nameRemoteProject?: ((remoteKey: string, directory: string) => Promise<string>) | null;
    nameRemoteMachine?: ((remoteKey: string) => Promise<string>) | null;
}
export declare const createTriggerSource: ({ buildOpenCodeUrl, getOpenCodeAuthHeaders, knownWalkLink, getSpacesHost, openRemoteFetch, nameRemoteProject, nameRemoteMachine, }: TriggerSourceDependencies) => {
    hostSource: TriggerSource;
    sourceFor: (spaceId: string | null) => TriggerSource;
};
export {};
