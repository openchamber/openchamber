export type GetServerId = () => Promise<string | null>;
export interface ServerIdentity {
    serverId?: string;
}
export declare const readServerId: (getServerId: GetServerId) => Promise<string | null>;
export declare const readServerIdentity: (getServerId: GetServerId) => Promise<ServerIdentity>;
