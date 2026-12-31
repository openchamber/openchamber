import { type SidebarSection } from '../settings/settings-sidebar.js';
export interface NodeSidebar {
    sections: SidebarSection[];
    hiddenSections: string[];
}
export declare const changesNodeSidebar: (changedKeys: readonly string[]) => boolean;
export declare const nodeSidebarOf: <Settings>(settings: Settings) => NodeSidebar;
