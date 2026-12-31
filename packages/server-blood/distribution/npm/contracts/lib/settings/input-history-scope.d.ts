export declare const DEFAULT_INPUT_HISTORY_SCOPE = "session";
export declare const DEFAULT_INPUT_HISTORY_LIMIT = 40;
export declare const isInputHistoryScope: (value: unknown) => value is 'global' | 'session';
export declare const isInputHistoryLimit: (value: unknown) => value is number;
