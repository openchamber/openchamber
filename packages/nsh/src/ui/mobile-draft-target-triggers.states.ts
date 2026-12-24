import type { DraftTargetProps } from "@/components/chat/composer/ui/DraftTargetSelectors";
import type { SessionDraft } from "@/stores/useSessionDraftsStore";

type FixtureProps = Pick<DraftTargetProps,
  "selectedMachineId" | "machineOptions" | "selectedProject" | "selectedDirectory" | "selectedBranchLabel"
  | "worktreeBranchOptions" | "machineWorktreeOptions" | "hasUncommittedChanges" | "showBranchSelector"
>;

type MobileDraftState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: FixtureProps;
  space?: boolean;
  folderName?: string;
  drafts?: SessionDraft[];
  lead?: boolean;
};

const root = "/workspace/writer";
const remoteRoot = "/nodes/0123456789ab/workspace/writer";
const local = { id: "local", label: "This computer", isLocal: true } satisfies NonNullable<FixtureProps["machineOptions"]>[number];
const workshop = { id: "0123456789ab", label: "Workshop" };
const machines = [local, workshop];
const project = { id: "writer", path: root, label: "Writer" };
const makeDraft = (id: string, text: string, updatedAt: number): SessionDraft => ({
  id, text, updatedAt, createdAt: updatedAt, projectId: project.id, directory: root, mentions: [], attachments: [],
});
const oneDraft = makeDraft("draft-release", "Release notes", 1700000000000);
const anotherDraft = makeDraft("draft-review", "Review the fixes", 1700000001000);
const base: FixtureProps = {
  selectedProject: project,
  selectedDirectory: root,
  selectedBranchLabel: "main",
  worktreeBranchOptions: [],
  hasUncommittedChanges: false,
  showBranchSelector: true,
};

function state(name: string, props: Partial<FixtureProps> = {}, options: Partial<Omit<MobileDraftState, "id" | "props">> = {}): MobileDraftState {
  return { id: `mobile-draft-target-triggers-${name}`, width: 350, direction: "ltr", props: { ...base, ...props }, ...options };
}

export const mobileDraftTargetTriggersStates = [
  state("main"),
  state("chat", { selectedProject: { id: "chat", path: "", kind: "chat" }, selectedDirectory: null, showBranchSelector: false }),
  state("local", { machineOptions: machines }),
  state("remote", { machineOptions: machines, selectedMachineId: workshop.id }),
  state("remote-unavailable", { machineOptions: [local, { ...workshop, unavailable: true }], selectedMachineId: workshop.id }),
  state("machine-unlisted", { machineOptions: [workshop], selectedMachineId: "fedcba987654" }),
  state("branch-unlabelled", { selectedBranchLabel: null }),
  state("dirty", { hasUncommittedChanges: true }),
  state("dirty-unlabelled", { selectedBranchLabel: null, hasUncommittedChanges: true }),
  state("worktree", { selectedDirectory: `${root}/fix`, selectedBranchLabel: "fix", worktreeBranchOptions: [{ value: `${root}/fix`, label: "fix" }] }),
  state("remote-worktree", { selectedDirectory: `${remoteRoot}/fix`, selectedBranchLabel: "fix", machineOptions: machines, selectedMachineId: workshop.id,
    machineWorktreeOptions: [{ value: `${remoteRoot}/fix`, root: remoteRoot, label: "fix" }] }),
  state("space", { selectedDirectory: "/spaces/abcd12345678/writer", selectedBranchLabel: "Scratch",
    worktreeBranchOptions: [{ value: "/spaces/abcd12345678/writer", label: "Scratch" }] }, { space: true }),
  state("path-label", { selectedProject: { id: "writer", path: `${root}/` } }),
  state("narrow", { machineOptions: machines, selectedProject: { ...project, label: "Архів матеріалів для наступного випуску" } }, { width: 170 }),
  state("rtl", { selectedProject: { ...project, label: "مشروع الإصدار" }, machineOptions: machines, hasUncommittedChanges: true }, { direction: "rtl" }),
  state("path-long", { selectedBranchLabel: "feature/keep-every-label-readable-on-a-phone-and-a-foldable" }, { width: 600 }),
  state("folder", {}, { folderName: "Release notes" }),
  state("one-draft", {}, { drafts: [oneDraft] }),
  state("two-drafts-lead", {}, { drafts: [anotherDraft, oneDraft], lead: true }),
];

export function mobileDraftTargetCases(selected?: string) {
  return mobileDraftTargetTriggersStates.filter(({ id, folderName, drafts, lead }) => selected ? id === selected : !folderName && !drafts && !lead);
}
