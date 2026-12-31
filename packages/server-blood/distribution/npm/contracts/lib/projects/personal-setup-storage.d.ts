import type { PlatformPath } from 'node:path';
import type { SharedProjectDocument } from './contracts.js';
type Locked = <Result>(key: string, filePath: string, mutate: () => Promise<Result>) => Promise<Result>;
export declare const createPersonalSetupStorage: ({ path, projectsDirPath, storageIdOf, sanitizeProjectID, withFileWriteLock, withProjectWriteLock, readJsonDocumentIfPresent, writeJsonDocumentAtomic, readCheckoutDocument, writeCheckoutDocument, }: {
    path: Pick<PlatformPath, 'join'>;
    projectsDirPath: string;
    storageIdOf: (projectID: string) => string;
    sanitizeProjectID: (projectID: string | undefined) => string;
    withFileWriteLock: Locked;
    withProjectWriteLock: <Result>(projectID: string, mutate: () => Promise<Result>) => Promise<Result>;
    readJsonDocumentIfPresent: (filePath: string, missingCodes: string[]) => Promise<SharedProjectDocument | null>;
    writeJsonDocumentAtomic: (filePath: string, document: SharedProjectDocument) => Promise<void>;
    readCheckoutDocument: (projectID: string) => Promise<SharedProjectDocument>;
    writeCheckoutDocument: (projectID: string, document: SharedProjectDocument) => Promise<void>;
}) => {
    resolveSetupPath: (projectID: string | undefined) => string;
    withSetupWriteLock: <Result>(projectID: string | undefined, mutate: (storageID: string) => Promise<Result>) => Promise<Result>;
    readSetup: (projectID: string | undefined) => Promise<{
        document: {
            [k: string]: unknown;
        };
        inCheckout: boolean;
    }>;
    readSetupOfStorage: (storageID: string, checkoutProjectID: string) => Promise<{
        document: {
            [k: string]: unknown;
        };
        inCheckout: boolean;
    }>;
    writeSetupOfStorage: (storageID: string, document: SharedProjectDocument) => Promise<void>;
    removeSetupFromCheckoutUnlocked: (projectID: string) => Promise<void>;
    adoptPersonalSetup: ({ projectID, sourceStorageID, targetStorageID }: {
        projectID: string;
        sourceStorageID: string;
        targetStorageID: string;
    }) => Promise<void>;
};
export {};
