export declare function createNoticePacer(send: (key: string) => void): {
    note: (key: string) => void;
    close: () => void;
};
