import type { Application } from '../shared/http-contracts.js';
import { type guestMarks } from './marks.js';
type PushedStateRoutesOptions = {
    persistPath: string;
    marks: Pick<typeof guestMarks, 'list'>;
};
export declare const registerGuestPushedStateRoutes: (app: Application, { persistPath, marks }: PushedStateRoutesOptions) => void;
export {};
