import { z } from 'zod';
import type { createGitHubAuthStore } from '../../github/auth.js';
import type { createSourceControlAuthStore } from '../../source-control/auth-storage.js';
import type { DirtyHint, SyncAdapter } from '../contracts.js';
declare const signInSchema: z.ZodObject<{
    provider: z.ZodEnum<{
        chatgpt: "chatgpt";
        "claude-code": "claude-code";
        forgejo: "forgejo";
        gitea: "gitea";
        github: "github";
        gitlab: "gitlab";
        linear: "linear";
        openai: "openai";
        opencode: "opencode";
        xai: "xai";
    }>;
    account: z.ZodString;
    label: z.ZodString;
    instance: z.ZodNullable<z.ZodString>;
    method: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
type SignIn = z.output<typeof signInSchema>;
declare const routeFor: (login: SignIn) => {
    readonly type: 'source-control';
    readonly provider: "chatgpt" | "claude-code" | "forgejo" | "gitea" | "github" | "gitlab" | "linear" | "openai" | "opencode" | "xai";
    readonly instance: string | null;
    readonly integrationId?: undefined;
    readonly methodId?: undefined;
} | {
    readonly provider?: undefined;
    readonly instance?: undefined;
    readonly type: 'linear';
    readonly integrationId?: undefined;
    readonly methodId?: undefined;
} | {
    readonly provider?: undefined;
    readonly instance?: undefined;
    readonly type: 'claude-cli';
    readonly integrationId?: undefined;
    readonly methodId?: undefined;
} | {
    readonly provider?: undefined;
    readonly instance?: undefined;
    readonly type: 'opencode';
    readonly integrationId: "chatgpt" | "forgejo" | "gitea" | "github" | "gitlab" | "openai" | "opencode" | "xai";
    readonly methodId: string | undefined;
};
type SignInSuggestion = SignIn & {
    devices: string[];
    action: ReturnType<typeof routeFor>;
};
export type SignInsAdapter = SyncAdapter & {
    missing: () => Promise<SignInSuggestion[]>;
};
export declare const createSignInsAdapter: ({ dataDir, home, deviceId, incarnation, github, sourceControl, watchCredentials }: {
    dataDir: string;
    home: string;
    deviceId: string;
    incarnation: string;
    github: ReturnType<typeof createGitHubAuthStore>;
    sourceControl: ReturnType<typeof createSourceControlAuthStore>;
    watchCredentials: (markDirty: (hint?: DirtyHint) => void) => () => void;
}) => SignInsAdapter;
export {};
