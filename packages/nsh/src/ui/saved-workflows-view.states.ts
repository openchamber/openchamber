import type { SavedWorkflow } from "@/lib/workflows/api";

export const SAVED_WORKFLOWS_DIRECTORY = "/workspace/openchamber";
export const SAVED_WORKFLOWS_ERROR = "The workflow changed before it could be saved";

const NEXT = Date.UTC(2026, 11, 14, 9, 0);
const LAST = Date.UTC(2026, 11, 10, 17, 30);

export type SavedWorkflowsViewState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  workflow: SavedWorkflow;
  write?: "hold" | "fail";
};

const scheduled: SavedWorkflow = {
  name: "nightly-audit",
  triggers: [{ cron: "0 9 * * 1-5", timezone: "Europe/Kyiv", nextFireAt: NEXT }],
  approval: "on",
  fingerprint: "f1",
  lastFire: { at: LAST, outcome: "started", runId: "run-1" },
};

export const savedWorkflowsViewStates: readonly SavedWorkflowsViewState[] = [
  { id: "saved-workflows-view-base", width: 360, direction: "ltr", workflow: scheduled },
  {
    id: "saved-workflows-view-off",
    width: 360,
    direction: "ltr",
    workflow: {
      name: "pr-review",
      triggers: [{ event: "pr" }, { event: "issue", nextFireAt: NEXT }],
      approval: "off",
      fingerprint: "f2",
      lastFire: { at: LAST, outcome: "failed", reason: "the agent stopped" },
    },
  },
  {
    id: "saved-workflows-view-outdated",
    width: 360,
    direction: "ltr",
    workflow: {
      name: "weekly-report",
      triggers: [{ cron: "0 8 * * 1", nextFireAt: null, error: "The schedule could not be read after the last edit of the file" }],
      approval: "outdated",
      fingerprint: "f3",
      lastFire: { at: LAST, outcome: "skipped", reason: "two runs were already open" },
    },
  },
  {
    id: "saved-workflows-view-queued",
    width: 360,
    direction: "ltr",
    workflow: { ...scheduled, name: "queued-audit", lastFire: { at: LAST, outcome: "queued", reason: "waiting for a free slot" } },
  },
  { id: "saved-workflows-view-broken", width: 360, direction: "ltr", workflow: { ...scheduled, name: "broken", error: "meta.name is missing", approval: "off" } },
  { id: "saved-workflows-view-none", width: 360, direction: "ltr", workflow: { name: "manual-only", triggers: [] } },
  {
    id: "saved-workflows-view-narrow",
    width: 200,
    direction: "ltr",
    workflow: { ...scheduled, name: "narrow-audit", lastFire: { at: LAST, outcome: "failed" } },
  },
  { id: "saved-workflows-view-rtl", width: 360, direction: "rtl", workflow: { ...scheduled, name: "تدقيق ليلي", triggers: [{ event: "تحديث مستندات المشروع ومراجعة التغييرات الجديدة" }] } },
  {
    id: "saved-workflows-view-webhook",
    width: 360,
    direction: "ltr",
    workflow: { name: "incoming-event", triggers: [{ webhook: "generic" }, { cron: "0 9 * * 1-5" }], webhook: null },
  },
  {
    id: "saved-workflows-view-webhook-broken",
    width: 360,
    direction: "ltr",
    workflow: { name: "broken-webhook", triggers: [{ webhook: "github", events: ["push"] }], error: "meta.name is missing" },
  },
  { id: "saved-workflows-view-pending", width: 360, direction: "ltr", workflow: { ...scheduled, name: "slow-write" }, write: "hold" },
  { id: "saved-workflows-view-pending-enable", width: 360, direction: "ltr", workflow: { ...scheduled, name: "slow-approval", approval: "off" }, write: "hold" },
  { id: "saved-workflows-view-failure", width: 360, direction: "ltr", workflow: { ...scheduled, name: "failed-write" }, write: "fail" },
];

export const savedWorkflowsViewColumns = [savedWorkflowsViewStates.slice(0, 6), savedWorkflowsViewStates.slice(6)];
