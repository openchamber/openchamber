import type { Octokit } from '@octokit/rest';
type CreateOctokit = (token: string, accountId: string, host: string) => Octokit | Promise<Octokit>;
type AuthenticatedUser = Awaited<ReturnType<Octokit['rest']['users']['getAuthenticated']>>['data'];
type Login = NonNullable<ReturnType<typeof toLogin>>;
declare const toLogin: (data: AuthenticatedUser, selector: string | null) => Readonly<{
    id: number;
    login: string;
    selector: string | null;
    user: Readonly<{
        id: number;
        login: string;
        avatarUrl: string | null;
        name: string | null;
    }>;
    profile: any;
}> | null;
export declare function readGhCliLogins(host: string | null | undefined, { createOctokit }: {
    createOctokit: CreateOctokit;
}): Promise<readonly Readonly<{
    id: number;
    login: string;
    selector: string | null;
    user: Readonly<{
        id: number;
        login: string;
        avatarUrl: string | null;
        name: string | null;
    }>;
    profile: any;
}>[]>;
export declare function findGhCliLogin(host: string | null | undefined, accountId: string | null | undefined, { createOctokit }: {
    createOctokit: CreateOctokit;
}): Promise<Readonly<{
    id: number;
    login: string;
    selector: string | null;
    user: Readonly<{
        id: number;
        login: string;
        avatarUrl: string | null;
        name: string | null;
    }>;
    profile: any;
}> | null>;
export declare const getGhCliLoginToken: (host: string | null | undefined, entry: Pick<Login, 'selector'>) => Promise<string | null>;
export {};
