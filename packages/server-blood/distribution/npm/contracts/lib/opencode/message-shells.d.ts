export declare const PART_SHELLS_HEADER = "x-openchamber-part-shells";
type MessagePageQuery = {
    cursor?: unknown;
    type?: unknown;
    order?: unknown;
    limit?: unknown;
};
export declare const CONTENT_SHELL_METADATA_KEY = "openchamberContentShell";
export declare const parsePartShellsHeader: (value: string | string[] | undefined) => Set<string> | null;
export declare const shellMessagePage: <Payload>(payload: Payload, keepWhole: ReadonlySet<string>, query?: MessagePageQuery) => Payload;
export {};
