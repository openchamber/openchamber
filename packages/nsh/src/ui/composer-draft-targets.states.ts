import type { ComponentProps } from "react";
import type { ComposerDraftTargets } from "@/components/chat/composer/ui/ComposerDraftTargets";

type Target = Omit<ComponentProps<typeof ComposerDraftTargets>, "theme" | "onOpenPicker">;
type State = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Target;
  body: "desktop" | "mobile" | null;
};

const project = { id: "compiler", path: "/repo/compiler", label: "Compiler" };
const branch = { value: project.path, label: "main" };
const base: Target = {
  projects: [project],
  selectedProject: project,
  selectedDirectory: project.path,
  selectedBranchLabel: branch.label,
  selectedBranchIsKnown: true,
  hasUncommittedChanges: false,
  projectRootBranchOption: branch,
  worktreeBranchOptions: [],
  spaceBranchOptions: [],
  machineBranchOptions: [],
  branchItems: [branch],
  showBranchSelector: true,
  onProjectChange: () => undefined,
  onDirectoryChange: () => undefined,
  isVSCode: false,
  isMobile: false,
  showSelectors: true,
  exiting: false,
  presentationClassName: "w-full",
};
const machine = { id: "build", label: "Build Mac", unavailable: true } as const;
const mobile = { ...base, isMobile: true, selectedMachineId: machine.id, machineOptions: [machine], hasUncommittedChanges: true };
const translated = { ...project, label: "مشروع الترجمة والمراجعة" };

export const composerDraftTargetsStates: readonly State[] = [
  { id: "desktop", width: 540, direction: "ltr", props: base, body: "desktop" },
  { id: "desktop-exiting", width: 540, direction: "ltr", props: { ...base, showSelectors: false, exiting: true }, body: "desktop" },
  { id: "desktop-hidden", width: 540, direction: "ltr", props: { ...base, showSelectors: false }, body: null },
  { id: "desktop-missing-project", width: 540, direction: "ltr", props: { ...base, selectedProject: null }, body: null },
  { id: "mobile", width: 350, direction: "ltr", props: mobile, body: "mobile" },
  { id: "mobile-exiting", width: 350, direction: "ltr", props: { ...mobile, showSelectors: false, exiting: true }, body: null },
  { id: "mobile-missing-project", width: 350, direction: "ltr", props: { ...mobile, selectedProject: null }, body: null },
  { id: "mobile-project-only", width: 220, direction: "ltr", props: { ...base, isMobile: true, showBranchSelector: false }, body: "mobile" },
  { id: "vscode-folder-only", width: 280, direction: "ltr", props: { ...base, isVSCode: true, showSelectors: false }, body: null },
  { id: "vscode-desktop", width: 380, direction: "ltr", props: { ...base, isVSCode: true }, body: "desktop" },
  { id: "rtl", width: 250, direction: "rtl", props: { ...base, projects: [translated], selectedProject: translated }, body: "desktop" },
];

export const composerDraftFolder = { id: "triage", name: "Triage", sessionIds: [], createdAt: 1 };
