import type { SettingsDocument } from './settings-helpers.js';
export declare const sanitizeMachineSettings: (candidate: SettingsDocument) => {
    nodeAgentSlots?: number | undefined;
    nodeIcon?: "apple" | "cloud" | "container" | "cpu" | "docker" | "globe" | "laptop" | "linux" | "mini" | "monitor" | "raspberry-pi" | "server" | "terminal" | "tower" | "windows" | undefined;
    nodeProjectsRoot?: string | undefined;
    machinePreviewDomain?: string | undefined;
};
