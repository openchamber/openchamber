export const revealMenuFixture = {
  width: 420,
  height: 400,
  locale: "de",
  trigger: "context-panel-reveal-menu-item-trigger",
  error: "context-panel-reveal-menu-item-error",
} as const;

export const revealPlatforms = [
  { id: "linux", agent: "X11; Linux x86_64", key: "common.revealPath.fileManager" },
  { id: "mac", agent: "Macintosh; Intel Mac OS X 10_15_7", key: "common.revealPath.finder" },
  { id: "windows", agent: "Windows NT 10.0; Win64; x64", key: "common.revealPath.fileExplorer" },
] as const;

export type ContextPanelRevealMenuItemState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  availability: "local" | "missing" | "browser" | "foreign" | "space" | "disabled" | "rejects" | "unsuccessful";
  props: {
    filePath: string;
    directory: string;
  };
};

const local = {
  directory: "/workspace/openchamber",
  filePath: "/workspace/openchamber/packages/ui/src/components/layout/ContextPanelRevealMenuItem.tsx",
};
const foreign = "/nodes/0123456789ab/workspace/openchamber";

export const contextPanelRevealMenuItemStates: readonly ContextPanelRevealMenuItemState[] = [
  { id: "context-panel-reveal-menu-item-base", width: 280, direction: "ltr", availability: "local", props: local },
  { id: "context-panel-reveal-menu-item-narrow", width: 212, direction: "ltr", availability: "local", props: local },
  { id: "context-panel-reveal-menu-item-rtl", width: 280, direction: "rtl", availability: "local", props: local },
  { id: "context-panel-reveal-menu-item-rejects", width: 280, direction: "ltr", availability: "rejects", props: local },
  { id: "context-panel-reveal-menu-item-unsuccessful", width: 280, direction: "ltr", availability: "unsuccessful", props: local },
  { id: "context-panel-reveal-menu-item-disabled", width: 280, direction: "ltr", availability: "disabled", props: local },
  { id: "context-panel-reveal-menu-item-missing", width: 280, direction: "ltr", availability: "missing", props: local },
  { id: "context-panel-reveal-menu-item-browser", width: 280, direction: "ltr", availability: "browser", props: local },
  {
    id: "context-panel-reveal-menu-item-foreign", width: 280, direction: "ltr", availability: "foreign",
    props: { directory: foreign, filePath: `${foreign}/src/index.ts` },
  },
  {
    id: "context-panel-reveal-menu-item-space", width: 280, direction: "ltr", availability: "space",
    props: { directory: "/spaces/0123456789ab/workspace", filePath: "/spaces/0123456789ab/workspace/src/файл.ts" },
  },
];
