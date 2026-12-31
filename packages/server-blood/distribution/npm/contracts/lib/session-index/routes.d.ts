import type { Application } from '../shared/http-contracts.js';
import type { SessionIndex } from './index.js';
interface ChildLink {
    parentID: string;
    directory: string;
    kind: string | null;
    archived: boolean;
}
export declare const childLinksOf: (index: Pick<SessionIndex, 'entries'>, isHidden: (sessionID: string) => boolean) => Map<string, ChildLink>;
export declare const registerSessionIndexRoutes: (app: Application, index: SessionIndex, isHidden: (sessionID: string) => boolean) => void;
export {};
