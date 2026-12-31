import type { createSpacesHost } from './host.js';
import type { createSpaceJourney } from './journey.js';
import type { createSpaceArchive } from './space-archive.js';
import type { createDockerPlace } from './places/docker.js';
import type { createDockerSetup } from './places/docker-setup.js';
type SpacesHost = ReturnType<typeof createSpacesHost>;
type Journey = ReturnType<typeof createSpaceJourney>;
interface Request {
    params: Record<string, string | string[] | undefined>;
    query?: {
        directory?: unknown;
        unsavedChats?: unknown;
    };
    body?: unknown;
}
interface Response {
    status: (code: number) => Response;
    json: <Body>(body: Body) => void;
}
type RouteHandler = (req: Request, res: Response) => void | Promise<void>;
type RouteApp = Record<'get' | 'put' | 'post' | 'delete', (path: string, handler: RouteHandler) => void>;
interface SwitchOptions {
    getHost: () => SpacesHost | null;
    setHost: (host: SpacesHost | null) => void;
    buildHost: () => Promise<SpacesHost>;
    startHost: (host: SpacesHost) => void;
    persist: (enabled: boolean) => Promise<void | object>;
    persistMachine?: (machine: string) => Promise<void | object>;
}
interface RouteOptions {
    getJourney: () => Journey | null;
    getPlaces?: () => ReturnType<typeof createDockerPlace>[];
    getDockerSetup?: () => {
        placeId: string;
        setup: ReturnType<typeof createDockerSetup>;
    } | null;
    readSwitch: ReturnType<typeof createSwitchController>['readSwitch'];
    setSwitch: ReturnType<typeof createSwitchController>['setSwitch'];
    setMachine?: ReturnType<typeof createSwitchController>['setMachine'];
    getArchive?: () => ReturnType<typeof createSpaceArchive> | null;
}
export declare const SPACES_ROUTE = "/api/openchamber/spaces";
export declare const answerFailure: (res: Response, cause: unknown) => void;
export declare function createSwitchController({ getHost, setHost, buildHost, startHost, persist, persistMachine }: SwitchOptions): {
    readSwitch: () => Promise<{
        enabled: boolean;
        spaces: {
            id: string;
            name: string;
            state: string;
        }[];
        failure?: undefined;
    } | {
        enabled: boolean;
        spaces: null;
        failure: {
            code: any;
            message: {};
        };
    }>;
    setSwitch: (enabled: boolean) => Promise<{
        enabled: boolean;
        stopped: never[];
        stillRunning: never[];
    } | {
        stopped: {
            id: string;
            name: string;
        }[];
        stillRunning: {
            code: unknown;
            message: unknown;
            details: unknown;
            cleanup?: import("./journey.js").JourneyFailure[];
            id: string;
            name: string;
        }[];
        unknown?: undefined;
        enabled: false;
    } | {
        stopped: {
            id: string;
            name: string;
        }[];
        stillRunning: {
            code: unknown;
            message: unknown;
            details: unknown;
            cleanup?: import("./journey.js").JourneyFailure[];
            id: string;
            name: string;
        }[];
        unknown: import("./journey.js").JourneyFailure;
        enabled: false;
    }>;
    setMachine: (machine: string) => Promise<{
        available: false;
        code: string;
        message: string;
        id: string;
        machine: string | null;
    } | {
        available: true;
        version: string;
        os: string;
        arch: string;
        hostIsolation: boolean;
        id: string;
        machine: string | null;
    } | null>;
};
export declare function registerSpaceRoutes(app: RouteApp, { getJourney, getPlaces, getDockerSetup, readSwitch, setSwitch, setMachine, getArchive }: RouteOptions): void;
export {};
