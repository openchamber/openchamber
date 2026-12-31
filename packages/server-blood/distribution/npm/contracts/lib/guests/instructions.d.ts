import fs from 'node:fs/promises';
export declare const createGuestInstructions: ({ dataDir, fsPromises }: {
    dataDir: string;
    fsPromises?: typeof fs;
}) => {
    set: (guestId: string, directory: string | null, text: string) => Promise<void>;
    remove: (guestId: string) => Promise<void>;
    forDirectory: (directory: string | null, guestIds: Set<string>) => Promise<{
        guestId: string;
        text: string;
    }[]>;
};
