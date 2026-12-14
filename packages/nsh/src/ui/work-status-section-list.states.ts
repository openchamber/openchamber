import type { GuestStatusView } from "@openchamber/sdk";
import type { WorkStatusPanelSectionId } from "@/components/chat/work-status/sections";
import type { WorkStatusSectionLayout } from "@/components/chat/work-status/useWorkStatusSectionLayout";
import type { GitStatus } from "@/lib/api/types";
import type { InstalledGuest } from "@/lib/guests/types";

const monitor: InstalledGuest = {
  id: "monitor",
  name: "Monitor",
  icon: "git-commit",
  statusTitle: "Monitor",
  statusSource: { path: "/status", interval: 60_000 },
  capabilities: { requested: [], granted: [] },
  service: { runtime: "host", granted: true },
};
const summary: InstalledGuest = { ...monitor, id: "summary", name: "Summary", statusTitle: "Summary", statusRequiresProject: true };

function layout(order: WorkStatusPanelSectionId[], hiddenSections: readonly string[] = []): WorkStatusSectionLayout {
  return {
    sectionOrder: order,
    hiddenSections,
    allSectionsHidden: order.every((id) => hiddenSections.includes(id)),
    extensionSections: {
      ids: ["ext:monitor", "ext:summary"],
      byId: new Map([["ext:monitor", monitor], ["ext:summary", summary]]),
    },
  };
}

export const statusView = (guest: string, session: string): GuestStatusView => ({
  rows: [{ kind: "line", id: "owner", label: guest === "monitor" ? `Rows of ${session}` : "Summary row", value: session }],
  controls: guest === "monitor" ? [{ kind: "button", id: "refresh", label: `Refresh ${session}` }] : [],
});

export type WorkStatusSectionListState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  sessionId: string | null;
  directory: string | null;
  repositoryEnabled: boolean;
  visible?: boolean;
  gitStatus?: GitStatus;
  layout: WorkStatusSectionLayout;
};

function state(name: string, arrangement: WorkStatusSectionLayout, changes: Partial<WorkStatusSectionListState> = {}): WorkStatusSectionListState {
  return {
    id: `work-status-section-list-${name}`,
    width: 340,
    direction: "ltr",
    sessionId: "ses_a",
    directory: "/repo",
    repositoryEnabled: false,
    layout: arrangement,
    ...changes,
  };
}

export const workStatusSectionListStates: readonly WorkStatusSectionListState[] = [
  state("monitor", layout(["ext:monitor"])),
  state("closing", layout(["ext:monitor"]), { visible: false }),
  state("ordered", layout(["ext:summary", "session", "ext:monitor", "repository"])),
  state("repository", layout(["repository", "ext:monitor"]), {
    repositoryEnabled: true,
    gitStatus: { current: "status-fixture", tracking: "origin/status-fixture", ahead: 0, behind: 0, files: [], isClean: true },
  }),
  state("hidden", layout(["ext:summary", "ext:monitor", "session"], ["ext:summary", "session"])),
  state("missing", layout(["ext:gone"])),
  state("projectless", layout(["ext:summary", "ext:monitor"]), { directory: null }),
  state("all-hidden", layout(["session", "ext:monitor", "contextSources"], ["session", "ext:monitor", "contextSources"])),
  state("context", layout(["contextSources"])),
  state("context-closing", layout(["contextSources"]), { visible: false }),
  state("no-session", layout(["contextSources"]), { sessionId: null }),
  state("narrow-rtl", layout(["ext:summary", "ext:monitor"]), { width: 220, direction: "rtl" }),
];
