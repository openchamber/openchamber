export type ProviderReadBody = string | number | boolean | null | undefined | ProviderReadBody[] | {
    [key: string]: ProviderReadBody;
};
export interface RefreshedSourceControlItem {
    owner: string;
    repo: string;
    number: number;
}
export interface RefreshedTrackerItem {
    identifier: string;
}
type TrackerSource = {
    list: () => readonly string[];
    uncached?: (provider: string) => boolean;
};
export interface ProviderReadCacheOptions {
    sourceControlProviderIds?: string[];
    trackers?: TrackerSource;
    now?: () => number;
    onChange?: (provider: string) => void;
    onItemRefresh?: (provider: string, item: RefreshedSourceControlItem | RefreshedTrackerItem) => void;
}
interface ProviderReadRequest {
    path: string;
    originalUrl: string;
    method?: string | undefined;
}
interface ProviderReadResponse {
    statusCode: number;
    status: (code: number) => ProviderReadResponse;
    json: (body?: ProviderReadBody) => ProviderReadResponse;
    on: (event: 'finish' | 'close', listener: () => void) => ProviderReadResponse;
}
type CacheMatcher = (subpath: string, params: URLSearchParams, body: ProviderReadBody) => boolean;
export declare function createProviderReadCache({ sourceControlProviderIds, trackers, now, onChange, onItemRefresh, }?: ProviderReadCacheOptions): {
    middleware: (req: ProviderReadRequest, res: ProviderReadResponse, next: () => void) => void | ProviderReadResponse;
    clear: (provider?: string, matches?: CacheMatcher | null) => void;
};
export {};
