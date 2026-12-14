import type { useSessionAutoCleanup } from "@/hooks/useSessionAutoCleanup";

type Cleanup = ReturnType<typeof useSessionAutoCleanup>;
type CleanupResult = Awaited<ReturnType<Cleanup["runCleanup"]>>;

export type RetentionState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  days: number;
  action: Cleanup["action"];
  status: Cleanup["status"];
  eligible: number;
  onlyArchived: boolean;
  includeInWork: boolean;
  workEnabled: boolean;
  autoCleanup: boolean;
  deletionDialog: boolean;
  running: boolean;
  mobile: boolean;
  outcome: "empty" | "partial" | "rejected" | "skipped";
};

const defaults = {
  width: 360,
  direction: "ltr",
  days: 30,
  action: "archive",
  status: "ready",
  eligible: 0,
  onlyArchived: false,
  includeInWork: false,
  workEnabled: true,
  autoCleanup: false,
  deletionDialog: true,
  running: false,
  mobile: false,
  outcome: "empty",
} satisfies Omit<RetentionState, "id">;

const state = (name: string, details: Partial<Omit<RetentionState, "id">> = {}): RetentionState => ({
  ...defaults,
  ...details,
  id: `session-retention-settings-${name}`,
});

export const retentionColumns = [
  [
    state("base", { width: 600 }),
    state("running", { width: 600, running: true, eligible: 6, includeInWork: true, outcome: "skipped" }),
    state("archived", { width: 600, onlyArchived: true, action: "delete", includeInWork: true }),
  ],
  [
    state("delete", { action: "delete", days: 45, eligible: 3, outcome: "partial" }),
    state("loading", { autoCleanup: true, days: 1, status: "loading", outcome: "skipped" }),
    state("error", { deletionDialog: false, workEnabled: false, days: 365, status: "error", outcome: "rejected" }),
  ],
  [
    state("rtl", { width: 260, direction: "rtl", days: 90, outcome: "partial" }),
    state("narrow", { width: 215, eligible: 125, days: 7 }),
    state("mobile", { width: 260, mobile: true, days: 1 }),
  ],
];

export const sessionRetentionSettingsStates = retentionColumns.flat();

export const retentionStateId = (name: string) => `session-retention-settings-${name}`;

export async function retentionFixtureResult(outcome: RetentionState["outcome"], action: Cleanup["action"]): Promise<CleanupResult> {
  switch (outcome) {
    case "rejected":
      throw new Error("Fixture load failed");
    case "skipped":
      return { action, completedIds: [], failedIds: [], skippedReason: "loading" };
    case "partial":
      return { action, completedIds: ["retained-1", "retained-2"], failedIds: ["retained-3"] };
    case "empty":
      return { action, completedIds: [], failedIds: [], skippedReason: "no-candidates" };
  }
}
