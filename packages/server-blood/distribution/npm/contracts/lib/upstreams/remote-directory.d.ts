type DirectoryValue = string | string[];
export declare const normalizeRemoteDirectory: (value: DirectoryValue) => string | null;
export declare const isUnderDirectory: (directory: string, root: string) => boolean;
export declare const isSpaceDirectory: (value: DirectoryValue) => boolean;
export declare const spaceIdOfSpaceDirectory: (value: DirectoryValue) => string;
export type RemoteDirectoryKind = 'space' | null;
export declare const remoteDirectoryKind: (directory: string) => RemoteDirectoryKind;
export {};
