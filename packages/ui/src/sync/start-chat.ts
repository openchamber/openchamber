type StartChat = { readonly runtimeKey: string; readonly sessionId: string };

let start: { readonly chat: StartChat | null } | null = { chat: null };

export const expectStartChat = (runtimeKey: string, sessionId: string): void => {
    start = { chat: { runtimeKey, sessionId } };
};

export const isAppStarting = (): boolean => start !== null;

export const isStartChat = (runtimeKey: string, sessionId: string | null): boolean =>
    start?.chat?.sessionId === sessionId && start.chat.runtimeKey === runtimeKey;

const keptFromBefore = new Set<string>();

export const keepFromBefore = <T extends { readonly id: string }>(files: T[]): T[] => {
    if (isAppStarting()) for (const file of files) keptFromBefore.add(file.id);
    return files;
};

export const wasKeptFromBefore = (fileId: string): boolean => keptFromBefore.has(fileId);

export const endAppStart = (): void => {
    start = null;
};
