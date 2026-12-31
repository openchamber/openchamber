import type { Application, Request } from '../shared/http-contracts.js';
import type { HubCaller } from '../node-self/routes.js';
import type { HubStanding } from '../client-auth/hub-clients.js';
import type { createLaterPages } from './later-pages.js';
import type { createOpenChamberControlService } from './service.js';
export interface ControlRoutesOptions {
    controlService: Pick<ReturnType<typeof createOpenChamberControlService>, 'execute' | 'answerPage' | 'secretFields' | 'answerSecret' | 'forgetSavedSecret'>;
    laterPages?: Pick<ReturnType<typeof createLaterPages>, 'load' | 'snapshot'> | null;
    hubCallerOf?: (req: Request) => Promise<HubCaller | null>;
    hubStandingOf?: (req: Request) => Promise<HubStanding>;
}
export declare const registerOpenChamberControlRoutes: (app: Application, { controlService, laterPages, hubCallerOf, hubStandingOf }: ControlRoutesOptions) => void;
