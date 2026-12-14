type FixtureTab = {
  id: string;
  label: string;
  icon: "terminal" | "play";
  renamable: boolean;
};

export type TerminalTabsSheetState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  defaultOpen?: boolean;
  props: {
    tabs: FixtureTab[];
    activeId: string | null;
  };
};

const shell: FixtureTab = { id: "shell", label: "Shell", icon: "terminal", renamable: true };
const build: FixtureTab = { id: "build", label: "Build workspace", icon: "play", renamable: false };
const long: FixtureTab = {
  id: "long",
  label: "Workspace terminal building the production bundle",
  icon: "terminal",
  renamable: true,
};

export const terminalTabsSheetStates: readonly TerminalTabsSheetState[] = [
  {
    id: "terminal-tabs-sheet-base",
    width: 320,
    direction: "ltr",
    defaultOpen: true,
    props: { tabs: [shell, build, long], activeId: "build" },
  },
  {
    id: "terminal-tabs-sheet-single",
    width: 320,
    direction: "ltr",
    props: { tabs: [shell], activeId: "shell" },
  },
  {
    id: "terminal-tabs-sheet-empty",
    width: 320,
    direction: "ltr",
    props: { tabs: [], activeId: null },
  },
  {
    id: "terminal-tabs-sheet-fallback",
    width: 320,
    direction: "ltr",
    props: { tabs: [shell, build], activeId: "removed" },
  },
  {
    id: "terminal-tabs-sheet-narrow",
    width: 160,
    direction: "ltr",
    props: { tabs: [long, build], activeId: "long" },
  },
  {
    id: "terminal-tabs-sheet-rtl",
    width: 320,
    direction: "rtl",
    props: { tabs: [{ ...shell, label: "طرفية Shell" }, build], activeId: null },
  },
];
