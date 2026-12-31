import type { Application } from '../shared/http-contracts.js';
import type { createReceivedPagesRuntime } from './received-runtime.js';
import { type createWalkthroughPublications } from './walkthroughs.js';
import { type createSharePagesRuntime } from './runtime.js';
export declare const registerReceivedPageRoutes: (app: Application, runtime: ReturnType<typeof createReceivedPagesRuntime>) => void;
export declare const registerSharePageRoutes: (app: Application, runtime: ReturnType<typeof createSharePagesRuntime> & {
    publications?: ReturnType<typeof createWalkthroughPublications>;
}) => void;
