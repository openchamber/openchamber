import nodeFsPromises from 'node:fs/promises';
export declare const isOutsideFileGranted: (token: string, target: string) => boolean;
export declare const mintOutsideFileGrant: (targetPath: string, { fsPromises, crypto, }?: {
    fsPromises?: Pick<typeof nodeFsPromises, 'realpath' | 'stat'>;
    crypto?: Pick<Crypto, 'randomUUID'>;
}) => Promise<{
    path: string;
    outsideFileGrant: `${string}-${string}-${string}-${string}-${string}`;
    expiresAt: number;
}>;
