import { type DeviceKeyAccess } from '../../vendor/account-core/index.js';
import type { Application, Request } from '../shared/http-contracts.js';
import { type OpenChamberAccountRuntime } from './runtime.js';
export declare const connectAsThisDevice: (runtime: Pick<OpenChamberAccountRuntime, 'connectGrant'>, keys: DeviceKeyAccess, accountId: string, target: {
    instanceId: string;
    machineDeviceId: string;
}) => Promise<{
    status: 'not_signed_in';
    grant?: undefined;
    expiresIn?: undefined;
    code?: undefined;
    approvalUrl?: undefined;
} | {
    grant?: undefined;
    expiresIn?: undefined;
    status: 'rejected';
    code: string;
    approvalUrl: string | null;
} | {
    status: "needs_enrolment" | "needs_setup";
} | {
    status: 'ok';
    grant: string;
    expiresIn: number;
    code?: undefined;
    approvalUrl?: undefined;
    proof: {
        deviceId: string;
        nonce: string;
        at: number;
        sig: string;
    };
}>;
export declare const registerOpenChamberAccountRoutes: (app: Application, runtime: OpenChamberAccountRuntime, keys: DeviceKeyAccess, mayRequestGrant: (req: Request, accountId: string) => boolean) => void;
