import type { SourceControlJsonObject, SourceControlMutationTarget } from '@openchamber/sdk';
import { sourceControlProviderSchemasV1 } from '@openchamber/sdk/schemas';
import { proxyGuestServiceRequest } from '../guests/service.js';
import type { z } from 'zod';
import type { SourceControlJson, SourceControlProviderInputs, SourceControlProviderMethod, SourceControlResourceMethod, ServiceContribution } from '@openchamber/sdk';
import type { ProviderDescriptor, ProviderReadContext, ProviderSession } from './provider-contract.js';
import type { GuestRecord } from '../guests/contracts.js';
import type { PatAccountAuthOptions } from './pat-account-auth.js';
import type { createOutboundHandles } from './outbound-handles.js';
import type { StandardMutationInput } from './standard-mutations.js';
import type { MutationContextInput } from './binding-service-contracts.js';
import type { MutationRecord } from './mutation-storage.js';
type ProviderData<M extends SourceControlProviderMethod> = z.output<typeof sourceControlProviderSchemasV1.data[M]>;
type ProviderGuest = Pick<GuestRecord, 'id' | 'name' | 'packageRoot' | 'capabilityGrants'> & {
    service: ServiceContribution;
};
type AllowUndefined<Fields> = {
    [Field in keyof Fields]: Record<never, never> extends Pick<Fields, Field> ? Fields[Field] | undefined : Fields[Field];
};
type ReadInput<M extends SourceControlResourceMethod> = AllowUndefined<Omit<SourceControlProviderInputs[M], 'context' | 'sourceRepo'>> & {
    sourceRepo?: {
        owner: string;
        repo: string;
    } | null | undefined;
    session: ProviderSession;
    context?: ProviderReadContext;
    revision?: SourceControlJson;
};
type SourceInput = {
    session: ProviderSession;
    context: ProviderReadContext;
    directory: string;
    remote: string;
    project: {
        id: string;
        owner: string;
        name: string;
    };
    number: number;
    expectedHeadSha: string;
    requestedRemoteName: string;
};
interface MutationStepInput {
    session: ProviderSession;
    route: string;
    kind: string;
    input: StandardMutationInput;
    resolved: ProviderData<'mutation.resolveTarget'>;
}
export interface ExtensionProviderOptions {
    descriptor: ProviderDescriptor & {
        extension: NonNullable<ProviderDescriptor['extension']>;
    };
    guest: ProviderGuest;
    currentGuest(guestId: string): Promise<GuestRecord | null>;
    reconcile(): void;
    store: PatAccountAuthOptions['store'];
    events: PatAccountAuthOptions['events'];
    handles: ReturnType<typeof createOutboundHandles>;
    persistPath: string;
    proxy?: typeof proxyGuestServiceRequest;
}
export declare function createExtensionProvider({ descriptor, guest, currentGuest, reconcile, store: sectionStore, events, handles, persistPath, proxy, }: ExtensionProviderOptions): Readonly<{
    descriptor: ProviderDescriptor & {
        extension: NonNullable<ProviderDescriptor['extension']>;
    };
    classifyFailure: (error: Parameters<PatAccountAuthOptions['classifyFailure']>[0]) => {};
    auth: Readonly<{
        setCliDisabled: ({ instance: origin, disabled }: {
            instance: string;
            disabled: boolean;
        }) => Promise<{
            available: boolean;
            disabled: boolean;
        }>;
        capabilities: ({ instance: origin }: {
            instance: string;
        }) => Promise<{
            authentication: boolean;
            authenticationMethods: {
                device: Readonly<{
                    available: false;
                    reason: "unsupported";
                }>;
                pat: Readonly<{
                    available: false;
                    reason: "unsupported";
                }> | {
                    available: boolean;
                };
                cli: Readonly<{
                    available: false;
                    reason: "unsupported";
                }> | {
                    available: boolean;
                    reason?: undefined;
                } | {
                    available: boolean;
                    reason: string;
                };
            };
        }>;
        status: ({ instance }: {
            instance: string;
        }) => Promise<import("./pat-account-auth.js").AccountStatus>;
        accounts: ({ instance: origin }: {
            instance: string;
        }) => Promise<{
            id: string;
            credentialId: string;
            credentialRevision: number;
            providerUserId: string;
            providerUserStatus: string;
            user: (Omit<import("./auth-storage.js").AuthUser, "avatarUrl" | "email" | "name"> & {
                avatarUrl?: string | null | undefined;
                name?: string | null | undefined;
                email?: string | null | undefined;
            } & {
                username?: string;
            }) & {
                provider: string;
                instance: string;
            };
            current: boolean;
            source: string;
            status: string;
            scope?: string;
        }[] | {
            id: string;
            credentialId: string;
            credentialRevision: number;
            providerUserId: string;
            providerUserStatus: string;
            user: {
                id: number | string;
                login: string;
                avatarUrl?: string;
                name?: string;
                email?: string;
                provider: string;
                instance: string;
            };
            scope: string;
            current: boolean;
            source: "oauth" | "pat";
            status: string;
        }[]>;
        connectToken: ({ instance: origin, token, username }: {
            instance: string;
            token: string;
            username?: string;
        }) => Promise<{
            connected: boolean;
            user: {
                id: number | string;
                avatarUrl?: string | null | undefined;
                name?: string | null | undefined;
                email?: string | null | undefined;
                username?: string;
                login: string;
            };
        }>;
        activate: ({ instance: origin, accountId }: {
            instance: string;
            accountId: string;
        }) => Promise<import("./pat-account-auth.js").AccountStatus>;
        remove: ({ instance: origin, accountId }: {
            instance: string;
            accountId: string;
        }) => Promise<{
            removed: boolean;
        }>;
        resolveAccount: ({ instance: origin, accountId: requestedAccountId }: {
            instance: string;
            accountId?: string;
        }) => Promise<Readonly<ProviderSession>>;
        invalidateAccount: ({ instance: origin, accountId, persisted }: {
            instance: string;
            accountId: string;
            persisted?: boolean;
        }) => Promise<boolean>;
        readCurrentAccountId: ({ instance: origin }: {
            instance: string;
        }) => Promise<string | null>;
        listInstances: () => Promise<string[]>;
        readSshUrl: ({ instance: origin }: {
            instance: string;
        }) => Promise<string | null>;
        listSshHosts: () => Promise<{
            instance: string;
            sshUrl: string;
        }[]>;
        setSshUrl: ({ instance: origin, sshUrl }: {
            instance: string;
            sshUrl: string | null;
        }) => Promise<{
            sshUrl: string | null;
        }>;
        listConnectedAccounts: () => Promise<{
            account: {
                provider: string;
                instance: string;
                accountId: string;
            };
            user: import("./auth-storage.js").AuthUser;
            credential: {
                credentialRevision: number;
                providerUserId: string;
            };
        }[]>;
        ownsHost: (input: Parameters<typeof import("./origin-instance.js").ownedOriginInstance>[0] & {
            sshPort?: number;
            knownSshHosts?: Array<{
                instance: string;
                sshUrl: string;
            }>;
        }) => string | null;
    } | {
        setCliDisabled?: undefined;
        capabilities: ({ instance: origin }: {
            instance: string;
        }) => Promise<{
            authentication: boolean;
            authenticationMethods: {
                device: Readonly<{
                    available: false;
                    reason: "unsupported";
                }>;
                pat: Readonly<{
                    available: false;
                    reason: "unsupported";
                }> | {
                    available: boolean;
                };
                cli: Readonly<{
                    available: false;
                    reason: "unsupported";
                }> | {
                    available: boolean;
                    reason?: undefined;
                } | {
                    available: boolean;
                    reason: string;
                };
            };
        }>;
        status: ({ instance }: {
            instance: string;
        }) => Promise<import("./pat-account-auth.js").AccountStatus>;
        accounts: ({ instance: origin }: {
            instance: string;
        }) => Promise<{
            id: string;
            credentialId: string;
            credentialRevision: number;
            providerUserId: string;
            providerUserStatus: string;
            user: (Omit<import("./auth-storage.js").AuthUser, "avatarUrl" | "email" | "name"> & {
                avatarUrl?: string | null | undefined;
                name?: string | null | undefined;
                email?: string | null | undefined;
            } & {
                username?: string;
            }) & {
                provider: string;
                instance: string;
            };
            current: boolean;
            source: string;
            status: string;
            scope?: string;
        }[] | {
            id: string;
            credentialId: string;
            credentialRevision: number;
            providerUserId: string;
            providerUserStatus: string;
            user: {
                id: number | string;
                login: string;
                avatarUrl?: string;
                name?: string;
                email?: string;
                provider: string;
                instance: string;
            };
            scope: string;
            current: boolean;
            source: "oauth" | "pat";
            status: string;
        }[]>;
        connectToken: ({ instance: origin, token, username }: {
            instance: string;
            token: string;
            username?: string;
        }) => Promise<{
            connected: boolean;
            user: {
                id: number | string;
                avatarUrl?: string | null | undefined;
                name?: string | null | undefined;
                email?: string | null | undefined;
                username?: string;
                login: string;
            };
        }>;
        activate: ({ instance: origin, accountId }: {
            instance: string;
            accountId: string;
        }) => Promise<import("./pat-account-auth.js").AccountStatus>;
        remove: ({ instance: origin, accountId }: {
            instance: string;
            accountId: string;
        }) => Promise<{
            removed: boolean;
        }>;
        resolveAccount: ({ instance: origin, accountId: requestedAccountId }: {
            instance: string;
            accountId?: string;
        }) => Promise<Readonly<ProviderSession>>;
        invalidateAccount: ({ instance: origin, accountId, persisted }: {
            instance: string;
            accountId: string;
            persisted?: boolean;
        }) => Promise<boolean>;
        readCurrentAccountId: ({ instance: origin }: {
            instance: string;
        }) => Promise<string | null>;
        listInstances: () => Promise<string[]>;
        readSshUrl: ({ instance: origin }: {
            instance: string;
        }) => Promise<string | null>;
        listSshHosts: () => Promise<{
            instance: string;
            sshUrl: string;
        }[]>;
        setSshUrl: ({ instance: origin, sshUrl }: {
            instance: string;
            sshUrl: string | null;
        }) => Promise<{
            sshUrl: string | null;
        }>;
        listConnectedAccounts: () => Promise<{
            account: {
                provider: string;
                instance: string;
                accountId: string;
            };
            user: import("./auth-storage.js").AuthUser;
            credential: {
                credentialRevision: number;
                providerUserId: string;
            };
        }[]>;
        ownsHost: (input: Parameters<typeof import("./origin-instance.js").ownedOriginInstance>[0] & {
            sshPort?: number;
            knownSshHosts?: Array<{
                instance: string;
                sshUrl: string;
            }>;
        }) => string | null;
    }>;
    transport: Readonly<{
        readCredential: ({ instance, credentialId, credentialRevision }: {
            instance: string;
            credentialId: string;
            credentialRevision?: number;
        }) => Promise<{
            credentialId: string;
            credentialRevision: number;
            providerUserId: string;
            status: "invalid" | "valid";
            source: "oauth" | "pat";
            user: import("./auth-storage.js").AuthUser;
            secret: string | undefined;
        } | null>;
    }>;
    resources: Readonly<{
        changeRequestStatus: ({ session, ...input }: {
            session: ProviderSession;
        } & Omit<SourceControlProviderInputs['changeRequestStatus'], 'context'> & {
            context: ProviderReadContext;
        }) => Promise<any>;
        listChangeRequests: ({ session, ...input }: ReadInput<'listChangeRequests'>) => Promise<any>;
        changeRequestContext: ({ session, ...input }: ReadInput<'changeRequestContext'>) => Promise<any>;
        reviewState: (input: ReadInput<'reviewState'>) => Promise<any>;
        listIssues: ({ session, ...input }: ReadInput<'listIssues'>) => Promise<any>;
        getIssue: ({ session, ...input }: ReadInput<'getIssue'>) => Promise<any>;
        issueComments: ({ session, ...input }: ReadInput<'issueComments'>) => Promise<any>;
        projectUpstream: ({ session, ...input }: ReadInput<'projectUpstream'>) => Promise<any>;
        projectBranches: ({ session, ...input }: ReadInput<'projectBranches'>) => Promise<any>;
        listLabels: ({ session, ...input }: ReadInput<'listLabels'>) => Promise<any>;
        listReviewerCandidates: ({ session, ...input }: ReadInput<'listReviewerCandidates'>) => Promise<any>;
        readChangeRequestPatch: ({ session, ...input }: ReadInput<'readChangeRequestPatch'>) => Promise<any>;
        readChangeRequestFile: ({ session, ...input }: ReadInput<'readChangeRequestFile'>) => Promise<any>;
        liveSummaries: ({ session, refs, issueRefs }: {
            session: ProviderSession;
        } & SourceControlProviderInputs['liveSummaries']) => Promise<any>;
        readChangeRequestHead: ({ session, ...input }: ReadInput<'readChangeRequestHead'>) => Promise<any>;
        resolveChangeRequestSource: ({ session, context, directory, remote, project, number, expectedHeadSha, requestedRemoteName }: SourceInput) => Promise<Readonly<{
            context: ProviderReadContext;
            sourceProject: any;
            targetProject: any;
            classification: any;
            headSha: string;
            headRef: any;
            endpoint: any;
            requestedRemoteName: string;
        }>>;
    }>;
    mutations: Readonly<{
        routes: readonly string[];
        prepare: ({ route, input, context, actor, credential }: {
            route: string;
            input: SourceControlJsonObject;
            context: MutationContextInput;
            actor: import("./provider-contract.js").AccountIdentity;
            credential: {
                accountId: string;
                credentialRevision: number;
            };
        }) => {
            kind: string;
            input: StandardMutationInput;
            digest: (target: SourceControlMutationTarget) => string;
        };
        resolveTarget: ({ session, context, kind, input, replayOf }: {
            session: ProviderSession;
            context: MutationContextInput;
            kind: string;
            input: StandardMutationInput;
            replayOf?: MutationRecord;
        }) => Promise<any>;
        perform: ({ session, route, kind, input, resolved }: MutationStepInput) => Promise<any>;
        reconcile: ({ session, route, kind, input, resolved }: MutationStepInput) => Promise<any>;
        classifyError: (cause: unknown) => "failed" | "outcome-unknown";
    }>;
    dispose: () => void;
}>;
export {};
