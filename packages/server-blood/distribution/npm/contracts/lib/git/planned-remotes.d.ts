import type { BindingRead } from '../source-control/binding-service-contracts.js';
import type { RepositoryAuthority } from './network-execution-contracts.js';
import type { CheckoutHydration, PlannedRemote } from './service-contracts.js';
type ReadBinding = (directory: string, plannedRemote?: PlannedRemote) => Promise<BindingRead>;
interface PinnedAuthority {
    authority: RepositoryAuthority;
    step: number;
}
export declare const authorityOf: (read: BindingRead) => RepositoryAuthority;
export declare const createWithPlannedRemote: <Result>({ directory, remote, serialize, readBinding, create }: {
    directory: string;
    remote: PlannedRemote | undefined;
    serialize: boolean;
    readBinding: ReadBinding;
    create(pinned: PinnedAuthority): Promise<Result>;
}) => Promise<Result>;
export declare const hydrateFollowingPlannedRemotes: ({ authority: pinned, step }: PinnedAuthority, hydrate: (authority: RepositoryAuthority) => Promise<CheckoutHydration | null | undefined>) => Promise<CheckoutHydration | null | undefined>;
export {};
