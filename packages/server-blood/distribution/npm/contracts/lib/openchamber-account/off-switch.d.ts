import type { Application } from '../shared/http-contracts.js';
export declare const ACCOUNTS_OFF_ERROR = "Accounts are not available on this server";
export declare const answerAccountsOff: (app: Application, prefix: string, passes?: (path: string) => boolean) => void;
