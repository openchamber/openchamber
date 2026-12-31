import type { createManagedSshCredentialStore } from '../../git/ssh-credential-storage.js';
import type { SyncAdapter } from '../contracts.js';
export declare const createSshKeysAdapter: ({ home, dataDir, store }: {
    home: string;
    dataDir: string;
    store: ReturnType<typeof createManagedSshCredentialStore>;
}) => SyncAdapter;
