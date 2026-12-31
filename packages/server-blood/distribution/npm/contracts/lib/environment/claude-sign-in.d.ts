export type ClaudeSignIn = {
    command: string;
    shell?: 'powershell';
} | {
    command: null;
};
export declare const claudeSignIn: (home: string | null, platform?: NodeJS.Platform) => ClaudeSignIn;
