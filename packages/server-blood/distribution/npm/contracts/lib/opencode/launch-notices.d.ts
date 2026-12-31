import { findInotifyShortage } from '../inotify.js';
import type { InotifyShortage } from '../inotify.js';
import type { ProcessEnvironment } from '../environment/variables.js';
export declare const openCodeLaunchNotices: (external: boolean) => {
    openCodeProxy: import("./managed-proxy-env.js").ManagedOpenCodeProxy | null;
    openCodeWatchShortage: InotifyShortage | null;
};
export declare const forgetOpenCodeLaunchNotices: () => void;
export declare const checkOpenCodeFileWatching: (env: ProcessEnvironment, wrapperType: string | null, findShortage?: typeof findInotifyShortage) => Promise<ProcessEnvironment>;
