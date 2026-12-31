import type { Application } from '../shared/http-contracts.js';
import type { SayTtsCapability } from './capability-runtime.js';
export declare function speechVoiceHeaderValue(voice: string): string;
export declare function registerTtsRoutes(app: Application, { sayTTSCapability }: {
    sayTTSCapability: Promise<SayTtsCapability>;
}): void;
