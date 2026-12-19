import type { ContextPanelMode } from "@/lib/surfaces/modes";
import type { ContextZone } from "@/lib/workspace/zones";
import type { ContextPanelTab } from "@/stores/ui/types";

type FixtureState = {
  id: string;
  directory: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  zone: ContextZone;
  variant?: "center" | "side";
  open: boolean;
  tabs: ContextPanelTab[];
};

function entry(mode: ContextPanelMode, id: string, targetPath: string | null): ContextPanelTab {
  return {
    mode, id, targetPath, targetDirectory: null, dedupeKey: id, label: null, sessionTitleFallback: null,
    readOnly: false, stagedDiff: false, diffScope: null, preview: false, ownerSessionId: null, targetSessionId: null, touchedAt: 0,
  };
}

function state(name: string, options: Partial<Omit<FixtureState, "id" | "directory">>): FixtureState {
  return {
    id: `context-panel-${name}`, directory: `/fixture/${name}`,
    direction: "ltr", width: 420, height: 380, zone: "right", open: true, tabs: [], ...options,
  };
}

export const contextPanelStates = [
  state("closed", { open: false, height: 100 }),
  state("browser", { tabs: [entry("browser", "browser-one", "https://example.test"), entry("browser", "browser-two", "https://example.org")] }),
  state("files", { tabs: [entry("file", "file-one", "/fixture/files/index.ts"), entry("file", "file-two", "/fixture/files/details.ts")] }),
  state("tree-only", { tabs: [entry("file", "tree-only", null)] }),
  state("side", { zone: "left", variant: "side", tabs: [entry("git", "git-left", null)] }),
  state("bottom", { zone: "bottom", width: 550, height: 520, tabs: [entry("diff", "diff-bottom", null)] }),
  state("center", { zone: "bottom", variant: "center", height: 370, tabs: [entry("diff", "diff-center", null)] }),
  state("narrow", { width: 276, tabs: [entry("browser", "browser-narrow", "https://thread-with-an-especially-long-domain.example")] }),
  state("rtl", { direction: "rtl", tabs: [entry("file", "file-rtl", "/fixture/rtl/ملف-طويل-ضمن-المشروع.ts")] }),
];
