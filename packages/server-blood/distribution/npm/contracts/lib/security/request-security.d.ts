import type http from 'node:http';
import type { Socket } from 'node:net';
import type { Duplex } from 'node:stream';
export interface SecurityRequest {
    headers: NodeJS.Dict<string | string[]>;
    socket?: Socket & {
        encrypted?: boolean;
    };
}
export interface FrameAncestorsOptions {
    allowLocalDevOrigins?: boolean;
    extra?: string | undefined;
}
export interface RequestSecurityDependencies {
    readSettingsFromDiskMigrated: () => Promise<PublicOriginSettings | null>;
    allowLocalDevOrigins?: boolean;
}
export interface PublicOriginSettings {
    publicOrigin?: string;
}
export type RequestOriginChecker = (req: SecurityRequest) => Promise<boolean>;
export declare const isOpaqueOriginRequest: (req: Pick<SecurityRequest, 'headers'> | null | undefined) => boolean;
export declare const allowsLocalDevOrigins: (env: NodeJS.ProcessEnv) => boolean;
export declare const isLocalDevClientOrigin: (origin: string) => boolean;
export declare const buildFrameAncestorsPolicy: ({ allowLocalDevOrigins, extra }?: FrameAncestorsOptions) => string;
export declare const resolveClientCorsHeaders: (req: Pick<SecurityRequest, 'headers'>, { allowLocalDevOrigins }?: {
    allowLocalDevOrigins?: boolean;
}) => Record<string, string> | null;
export declare const needsSocketAuth: (uiAuthEnabled: boolean | undefined, req: SecurityRequest) => boolean;
export declare const isPasswordlessSocketOriginAllowed: (req: SecurityRequest, isRequestOriginAllowed: RequestOriginChecker) => Promise<boolean>;
export declare const createRequestSecurityRuntime: (deps: RequestSecurityDependencies) => {
    getUiSessionTokenFromRequest: (req: Pick<SecurityRequest, 'headers'> | null | undefined) => string | null;
    rejectWebSocketUpgrade: (socket: Duplex | null | undefined, statusCode: number, reason?: string) => void;
    isRequestOriginAllowed: (req: SecurityRequest) => Promise<boolean>;
    guardPasswordlessHosts: (server: http.Server, hasUiPassword: () => boolean) => http.Server<typeof http.IncomingMessage, typeof http.ServerResponse>;
};
