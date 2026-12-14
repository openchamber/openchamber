export type TerminalTab = { id: string; label: string; renamable: boolean };

export const terminalTabs: TerminalTab[] = [
  { id: "t1", label: "zsh", renamable: true },
  { id: "t2", label: "dev server", renamable: true },
  { id: "t3", label: "bun run test --watch on the whole workspace", renamable: false },
];

export type TerminalTabsBarState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  tabs: TerminalTab[];
  activeId: string | null;
  inPanelHeader: boolean;
};

export const terminalTabsBarStates: readonly TerminalTabsBarState[] = [
  { id: "terminal-tabs-bar-default", width: 560, height: 28, direction: "ltr", tabs: terminalTabs, activeId: "t2", inPanelHeader: false },
  { id: "terminal-tabs-bar-panel-header", width: 560, height: 36, direction: "ltr", tabs: terminalTabs, activeId: "t1", inPanelHeader: true },
  { id: "terminal-tabs-bar-single", width: 560, height: 28, direction: "ltr", tabs: terminalTabs.slice(0, 1), activeId: "t1", inPanelHeader: false },
  { id: "terminal-tabs-bar-narrow", width: 240, height: 28, direction: "ltr", tabs: terminalTabs, activeId: "t3", inPanelHeader: false },
  { id: "terminal-tabs-bar-rtl", width: 560, height: 28, direction: "rtl", tabs: terminalTabs, activeId: "t2", inPanelHeader: false },
];

export type TerminalTabsBarDeviceVariant = {
  id: string;
  device: "phone" | "tablet";
  width: number;
  height: number;
  facts: { isMobile: boolean; isTablet: boolean; screenWidth: number; tabletLayout: boolean };
};

export const terminalTabsBarDeviceVariants: readonly TerminalTabsBarDeviceVariant[] = [
  { id: "terminal-tabs-bar-phone", device: "phone", width: 390, height: 844, facts: { isMobile: true, isTablet: false, screenWidth: 390, tabletLayout: false } },
  { id: "terminal-tabs-bar-tablet", device: "tablet", width: 1000, height: 800, facts: { isMobile: false, isTablet: true, screenWidth: 1000, tabletLayout: true } },
];

export const terminalTabsBarDeviceVariant = (device: string | null, unit: string | null): TerminalTabsBarDeviceVariant | undefined =>
  terminalTabsBarDeviceVariants.find((variant) => variant.device === device || variant.id === unit);
