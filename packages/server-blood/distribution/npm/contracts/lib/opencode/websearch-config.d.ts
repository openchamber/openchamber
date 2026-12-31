import type { CompactionUpdate, ExperimentalConfigFlag, WebSearchSelection } from './config-v2.js';
export declare function setWebSearchSelection(selection: WebSearchSelection): {
    path: string;
    changed: boolean;
};
export declare function getVideoModel(): {
    disabled: boolean;
    model: string | null;
};
export declare function setVideoModel(model: string | null): {
    changed: boolean;
};
export declare function setWarmingEnabled(enabled: boolean): {
    path: string;
    changed: boolean;
};
export declare function setWarmingDuration(minutes: number): {
    path: string;
    changed: boolean;
};
export declare function setCompactionSettings(update: CompactionUpdate): {
    path: string;
    changed: boolean;
};
export declare function setExperimentalFlag(flag: ExperimentalConfigFlag, enabled: boolean): {
    path: string;
    changed: boolean;
};
export declare function getWebSearchSource(directory: string | null): {
    projectPath: string | null;
};
