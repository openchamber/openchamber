import type { AccountStorageBackend, PlanConflict } from "@/lib/account/storage";

export type PlanConflictDialogState = {
  id: string;
  title: string;
  width: number;
  locale: "en" | "ar";
  conflict: PlanConflict | "loading" | "gone";
  closed?: boolean;
  resolve?: "pending" | "changed" | "failed" | "late";
};

const key = "release-plan";
const single: PlanConflict = {
  key, token: "plan-token", local: "Ship on Friday",
  chunks: [{ type: "conflict", base: ["Draft"], local: ["Ship on Friday"], remote: ["Ship on Monday"] }],
};
const multi: PlanConflict = {
  ...single,
  local: "Release plan\nShip on Friday\nNotify support",
  chunks: [
    { type: "ok", lines: ["Release plan\n"] },
    single.chunks[0],
    { type: "ok", lines: ["\n"] },
    { type: "conflict", base: ["Notify the team"], local: ["Notify support"], remote: ["Notify customers"] },
  ],
};
const long = "راجع نتائج الاختبار مع الفريق قبل نشر الخطة";
const removed: PlanConflict = {
  ...single,
  local: "",
  chunks: [{ type: "conflict", base: ["Draft"], local: [], remote: [Array(12).fill(long).join("\n")] }],
};

const base = { title: "Release plan", width: 1280, locale: "en" } as const;

export const planConflictDialogStates: readonly [PlanConflictDialogState, ...PlanConflictDialogState[]] = [
  { ...base, id: "plan-conflict-dialog", conflict: multi },
  { ...base, id: "plan-conflict-dialog-closed", conflict: single, closed: true },
  { ...base, id: "plan-conflict-dialog-loading", conflict: "loading" },
  { ...base, id: "plan-conflict-dialog-gone", conflict: "gone" },
  { ...base, id: "plan-conflict-dialog-clean", conflict: { ...single, chunks: [{ type: "ok", lines: ["Unchanged"] }] } },
  { ...base, id: "plan-conflict-dialog-single", conflict: single },
  { ...base, id: "plan-conflict-dialog-narrow", width: 390, conflict: multi },
  { ...base, id: "plan-conflict-dialog-rtl", locale: "ar", title: "خطة إصدار نهاية العام", conflict: removed },
  { ...base, id: "plan-conflict-dialog-pending", conflict: single, resolve: "pending" },
  { ...base, id: "plan-conflict-dialog-reopen-during-save", conflict: single, resolve: "late" },
  { ...base, id: "plan-conflict-dialog-changed", conflict: single, resolve: "changed" },
  { ...base, id: "plan-conflict-dialog-failed", conflict: single, resolve: "failed" },
];

export const planConflictDialogState = (id: string) =>
  planConflictDialogStates.find((state) => state.id === id) ?? planConflictDialogStates[0];

export const planConflictTarget = (state: PlanConflictDialogState) => ({ key, title: state.title });

export function planConflictBackend(
  state: PlanConflictDialogState,
  resolvePlan: AccountStorageBackend["resolvePlan"],
): AccountStorageBackend {
  const unused = () => { throw new Error("Unexpected account storage operation"); };
  return {
    kind: "server",
    planConflict: async () => {
      if (state.conflict === "loading") return new Promise<PlanConflict>(() => {});
      if (state.conflict === "gone") throw new Error("Conflict not found");
      return state.conflict;
    },
    resolvePlan,
    keys: unused,
    refreshKeys: unused,
    beginSetup: unused,
    beginNewKit: unused,
    draft: unused,
    discardDraft: unused,
    confirmDraft: unused,
    startEnrolment: unused,
    confirmMatchSeen: unused,
    openInvitation: unused,
    closeInvitation: unused,
    startMatch: unused,
    confirmMatch: unused,
    cancelEnrolment: unused,
    approve: unused,
    checkCode: unused,
    deny: unused,
    restore: unused,
    rejoin: unused,
    syncStatus: unused,
    setKind: unused,
    chooseFirstSync: unused,
    confirmDeletes: unused,
    exportArchive: unused,
    syncNow: unused,
    setRetired: unused,
    subscribe: unused,
  };
}
