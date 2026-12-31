import type { CredentialSource } from '../opencode/auth.js';
export declare function createSshPassphraseStore(source: Required<Pick<CredentialSource, 'create' | 'list' | 'remove'>>): {
    create: (id: string, passphrase: string) => Promise<void>;
    read: (id: string) => Promise<string | null>;
    remove: (id: string) => Promise<void>;
};
