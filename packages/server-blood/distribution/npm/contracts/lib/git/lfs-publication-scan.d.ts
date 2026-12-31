type LocalGitQuery = (args: string[], input: Buffer, maxOutputBytes: number) => Promise<Buffer>;
type PushEndpointListing = () => Promise<string>;
export declare function scanLfsPublication(sourceSha: string, query: LocalGitQuery, listPushEndpoint: PushEndpointListing): Promise<Readonly<import("./lfs-discovery.js").LfsPointer>[]>;
export {};
