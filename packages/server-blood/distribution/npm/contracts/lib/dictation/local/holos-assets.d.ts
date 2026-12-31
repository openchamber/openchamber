interface HolosAssets {
    [group: string]: Record<string, [url: string, bytes: number, sha256: string]>;
}
export declare const holosAssets: HolosAssets;
export {};
