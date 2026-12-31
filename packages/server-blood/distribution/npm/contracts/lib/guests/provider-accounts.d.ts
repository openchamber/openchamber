import type { ServiceProviderAccounts } from '@openchamber/sdk';
import type { ServiceProviderAccountActivation, ServiceProviderAccountActivationResult } from '@openchamber/sdk';
import type { Application } from '../shared/http-contracts.js';
type ProviderAccountsConnection = {
    buildOpenCodeUrl: (path: string, prefix?: string) => string;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    getDefaultDirectory: () => Promise<string | null>;
    getAccountWrites: () => AccountWrites | null;
};
type AccountWrites = {
    withAccountWrite: <Result>(run: () => Promise<Result>) => Promise<Result>;
    noteAccountSwitch: (accountId: string) => void;
};
export declare class ProviderAccountsError extends Error {
    name: string;
}
export declare const createProviderAccounts: ({ buildOpenCodeUrl, getOpenCodeAuthHeaders, getDefaultDirectory, getAccountWrites }: ProviderAccountsConnection) => {
    list: () => Promise<ServiceProviderAccounts[]>;
    activate: ({ providerId, accountId, expectedActiveAccountId }: ServiceProviderAccountActivation, mayActivate: () => Promise<boolean>) => Promise<ServiceProviderAccountActivationResult | 'missing' | 'refused'>;
    activateForUser: (accountId: string, cancelled: AbortSignal) => Promise<"missing" | "switched" | "unchanged">;
};
export declare const registerProviderAccountRoutes: (app: Pick<Application, 'use'>, { activateForUser }: Pick<ReturnType<typeof createProviderAccounts>, 'activateForUser'>) => void;
export {};
