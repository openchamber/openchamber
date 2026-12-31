type Permission = string | null | undefined;
export declare const itemAccessOf: (permission: Permission) => {
    writeAccess?: boolean;
};
export declare const pullAccessOf: (permission: Permission) => {
    writeAccess?: boolean;
    branchWriteAccess?: boolean;
};
export {};
