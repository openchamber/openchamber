import { colorScheme, View } from "nsh";
import type { JSX } from "nsh";

import type { DraftTargetProps } from "@/components/chat/composer/ui/DraftTargetSelectors";
import { normalizePath } from "@/lib/pathNormalization";
import { getDefaultTheme } from "@/lib/theme/themes";

import { t } from "../lib/i18n";
import { DraftFolderTarget } from "./draft-folder-target";
import { DraftKindToggle } from "./draft-kind-toggle";
import { MobileDraftsHerePicker } from "./drafts-here-picker";
import { ProjectIcon } from "./draft-target-selectors";
import { Icon } from "./icon";

export type MobileDraftPicker = "machine" | "project" | "branch";

export type MobileDraftTargetTriggersProps = Pick<DraftTargetProps,
  "selectedMachineId" | "machineOptions" | "selectedProject" | "selectedDirectory" | "selectedBranchLabel"
  | "worktreeBranchOptions" | "machineWorktreeOptions" | "hasUncommittedChanges" | "showBranchSelector"
> & Partial<Pick<DraftTargetProps, "theme">> & {
  onOpenPicker: (picker: MobileDraftPicker) => void;
  selectedIsSpace?: boolean;
  projectDisplayLabel?: string;
  folderTarget?: Parameters<typeof DraftFolderTarget>[0];
  draftsHere?: Parameters<typeof MobileDraftsHerePicker>[0];
  draftKind?: Omit<Parameters<typeof DraftKindToggle>[0], "compact">;
  testID?: string;
};

const GLYPH = "size-3.5 shrink-0 text-muted-foreground";

function Trigger(props: { name: string; glyph: JSX.Element; warning?: boolean; onPress: () => void; testID?: string }) {
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.name}
      onPress={props.onPress}
      class="h-7 max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9 shrink-0 flex-row items-center gap-0.5 rounded-lg px-1.5 text-foreground/80 hover:bg-interactive-hover focus-visible:ring-2 focus-visible:ring-ring"
    >
      {props.glyph}
      {props.warning ? <View class="size-1.5 shrink-0 rounded-full bg-status-warning" accessibilityElementsHidden /> : null}
      <Icon name="arrow-down-s" class={GLYPH} />
    </View>
  );
}

export function MobileDraftTargetTriggers(props: MobileDraftTargetTriggersProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  return () => {
    const { machineOptions = [], selectedProject, selectedDirectory, selectedBranchLabel, hasUncommittedChanges } = props;
    const selectedMachine = machineOptions.find((option) => option.id === (props.selectedMachineId ?? "local"));
    const selectedIsWorktree = selectedDirectory !== null && (
      props.worktreeBranchOptions.some(({ value }) => value === selectedDirectory)
      || props.machineWorktreeOptions?.some(({ value }) => value === selectedDirectory)
    );
    const branch = selectedBranchLabel ?? t("chat.chatInput.branch");
    const projectName = selectedProject.kind === "chat"
      ? t("chat.chatInput.chooseProject")
      : props.projectDisplayLabel ?? (selectedProject.label?.trim() || normalizePath(selectedProject.path)?.split("/").at(-1) || "/");
    return (
      <View testID={props.testID} class="mb-1.5 min-w-0 flex-row items-center gap-1 px-0.5">
        {machineOptions.length > 0 ? (
          <Trigger
            testID={id("machine")}
            name={selectedMachine?.label ?? t("chat.chatInput.machines.thisComputer")}
            warning={selectedMachine?.unavailable}
            glyph={<Icon name="server" class={GLYPH} />}
            onPress={() => props.onOpenPicker("machine")}
          />
        ) : null}
        <Trigger
          testID={id("project")}
          name={projectName}
          glyph={<ProjectIcon project={selectedProject} theme={props.theme ?? getDefaultTheme(colorScheme() === "dark")} />}
          onPress={() => props.onOpenPicker("project")}
        />
        {props.showBranchSelector ? (
          <Trigger
            testID={id("branch")}
            name={hasUncommittedChanges ? `${branch} · ${t("chat.draftDirtyNotice.shortLabel")}` : branch}
            warning={hasUncommittedChanges}
            glyph={<Icon name={props.selectedIsSpace ? "instance" : selectedIsWorktree ? "worktree" : "git-branch"} class={GLYPH} />}
            onPress={() => props.onOpenPicker("branch")}
          />
        ) : null}
        <DraftFolderTarget {...props.folderTarget} testID={id("folder")} />
        <View class="ms-auto shrink-0 flex-row items-center gap-1">
          <MobileDraftsHerePicker {...props.draftsHere} testID={id("drafts")} />
          <DraftKindToggle {...props.draftKind} compact testID={id("kind")} />
        </View>
      </View>
    );
  };
}
