export declare const CHATS_SCOPE_PUBLIC_ID = "openchamber:chats";
interface ChatsDefaultsSettings {
    chatsDefaultAgent?: unknown;
    chatsDefaultModel?: unknown;
    chatsDefaultVariant?: unknown;
}
export declare const readChatsDefaults: (settings: ChatsDefaultsSettings | null | undefined) => {
    defaultAgent: string | null;
    defaultModel: string | null;
    defaultVariant: string | null;
};
export declare const createChatsScope: (chatsRoot: string) => {
    id: string;
    root: string;
    toStorageID: (projectID: string) => string;
    toPublicID: (projectID: string) => string;
    contains: (directory: string) => boolean;
    refreshRealRoot: () => Promise<string>;
    createChatDirectory: (now?: Date) => Promise<string>;
    discardChatDirectory: (directory: string) => Promise<void | undefined>;
};
export {};
