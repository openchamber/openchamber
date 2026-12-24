import { colorScheme, computed, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { DraftTargetProps } from "@/components/chat/composer/ui/DraftTargetSelectors";
import { spaceIdOfLocation } from "@/lib/locations/location";
import { normalizePath } from "@/lib/pathNormalization";
import { getDefaultTheme } from "@/lib/theme/themes";

import { t } from "../lib/i18n";
import { cx } from "./class-names";
import { DraftFolderTarget, useDraftFolderName } from "./draft-folder-target";
import { DraftKindToggle } from "./draft-kind-toggle";
import { MobileDraftsHerePicker } from "./drafts-here-picker";
import { ProjectIcon } from "./draft-target-selectors";
import { Icon } from "./icon";
import { rem } from "./root-size";

export type MobileDraftPicker = "machine" | "project" | "branch";

export type MobileDraftTargetTriggersProps = Pick<DraftTargetProps,
  "selectedMachineId" | "machineOptions" | "selectedProject" | "selectedDirectory" | "selectedBranchLabel"
  | "worktreeBranchOptions" | "machineWorktreeOptions" | "hasUncommittedChanges" | "showBranchSelector"
> & Partial<Pick<DraftTargetProps, "theme">> & {
  onOpenPicker: (picker: MobileDraftPicker) => void;
  selectedIsSpace?: boolean;
  projectDisplayLabel?: (project: { label?: string; path: string }) => string;
  folderTarget?: Parameters<typeof DraftFolderTarget>[0];
  draftsHere?: Parameters<typeof MobileDraftsHerePicker>[0];
  draftKind?: Omit<Parameters<typeof DraftKindToggle>[0], "compact">;
  testID?: string;
};

const GLYPH = "size-3.5 shrink-0 text-muted-foreground";
const FOLD_ORDER = ["machine", "branch", "project"] as const;
const LABEL = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const GAP = 0.25;
const TRIGGER_WIDTH = 0.375 + 0.875 + GAP + 0.875 + 0.375;
const DOT_WIDTH = 0.375 + GAP;
const ROW_PADDING = 0.25;
const LABEL_CAP = 16;
const NONE: ReadonlySet<MobileDraftPicker> = new Set();

type TriggerPart = {
  label: string;
  name: string;
  warning: boolean;
};

function Trigger(props: { part: TriggerPart; glyph: JSX.Element; folded: boolean; clippedWidth?: number; onPress: () => void; testID?: string }) {
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.part.name}
      onPress={props.onPress}
      class={cx("h-7 max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9 shrink-0 cursor-pointer flex-row items-center gap-1 rounded-lg px-1.5 font-medium text-foreground/80 hover:bg-interactive-hover focus-visible:bg-interactive-hover", LABEL)}
    >
      {props.glyph}
      {props.folded ? null : (
        <Text testID={props.testID ? `${props.testID}-label` : undefined} class="shrink-0 truncate" style={{ width: props.clippedWidth }}>
          {props.part.label}
        </Text>
      )}
      {props.part.warning ? <View class="size-1.5 shrink-0 rounded-full bg-status-warning" accessibilityElementsHidden /> : null}
      <Icon name="arrow-down-s" class={GLYPH} />
    </View>
  );
}

export function MobileDraftTargetTriggers(props: MobileDraftTargetTriggersProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const rowWidth = signal(0);
  const trailingWidth = signal(0);
  const labelWidths = {
    machine: signal(0),
    project: signal(0),
    branch: signal(0),
  };
  const folderName = useDraftFolderName(() => props.folderTarget ?? {});

  const machine = computed((): TriggerPart | null => {
    const options = props.machineOptions ?? [];
    if (options.length === 0) return null;
    const selected = options.find((option) => option.id === (props.selectedMachineId ?? "local"));
    const label = selected?.label ?? t("chat.chatInput.machines.thisComputer");
    return { label, name: label, warning: selected?.unavailable === true };
  });
  const project = computed((): TriggerPart => {
    const selected = props.selectedProject;
    const label = selected.kind === "chat"
      ? t("chat.chatInput.chooseProject")
      : props.projectDisplayLabel?.(selected) ?? (selected.label?.trim() || normalizePath(selected.path)?.split("/").at(-1) || "/");
    return { label, name: label, warning: false };
  });
  const branch = computed((): TriggerPart | null => {
    if (!props.showBranchSelector) return null;
    const label = props.selectedBranchLabel ?? t("chat.chatInput.branch");
    return {
      label,
      name: props.hasUncommittedChanges ? `${label} · ${t("chat.draftDirtyNotice.shortLabel")}` : label,
      warning: props.hasUncommittedChanges,
    };
  });
  const parts = { machine, project, branch };
  const branchIcon = () => {
    const directory = props.selectedDirectory;
    if (props.selectedIsSpace ?? spaceIdOfLocation(directory) !== null) return "instance";
    const isWorktree = directory !== null
      && [...props.worktreeBranchOptions, ...(props.machineWorktreeOptions ?? [])].some(({ value }) => value === directory);
    return isWorktree ? "worktree" : "git-branch";
  };

  const innerWidth = () => Math.max(0, rowWidth() - rem(ROW_PADDING));
  const maxLabelWidth = computed(() => rowWidth() > 0 ? Math.min(rem(LABEL_CAP), innerWidth() * 0.32) : rem(LABEL_CAP));
  const clippedWidth = (key: MobileDraftPicker) => labelWidths[key]() > maxLabelWidth() ? maxLabelWidth() : undefined;
  const folded = computed((): ReadonlySet<MobileDraftPicker> => {
    if (rowWidth() <= 0) return NONE;
    let free = innerWidth() - trailingWidth() - (folderName() ? rem(GAP) : 0);
    const room = new Map<MobileDraftPicker, number>();
    for (const key of FOLD_ORDER) {
      const part = parts[key]();
      if (!part) continue;
      const label = Math.min(labelWidths[key](), maxLabelWidth()) + rem(GAP);
      room.set(key, label);
      free -= rem(TRIGGER_WIDTH + (part.warning ? DOT_WIDTH : 0) + GAP) + label;
    }
    const result = new Set<MobileDraftPicker>();
    for (const [key, label] of room) {
      if (free >= -0.5) break;
      result.add(key);
      free += label;
    }
    return result;
  });

  const probe = (key: MobileDraftPicker) => (
    <Text class="shrink-0 whitespace-nowrap" onTextLayout={({ lines }) => labelWidths[key].set(lines[0]?.bounds.size.width ?? 0)}>
      {parts[key]()?.label ?? ""}
    </Text>
  );

  return (
    <View
      testID={props.testID}
      class="relative mb-1.5 min-w-0 flex-row items-center gap-1 overflow-hidden px-0.5"
      onLayout={({ bounds }) => rowWidth.set(bounds.size.width)}
    >
      <View
        accessibilityElementsHidden
        class={cx("invisible pointer-events-none absolute inset-0 flex-row items-start font-medium", LABEL)}
      >
        {probe("machine")}
        {probe("project")}
        {probe("branch")}
      </View>
      <If when={machine()}>
        {(part) => (
          <Trigger
            testID={id("machine")}
            part={part()}
            folded={folded().has("machine")}
            clippedWidth={clippedWidth("machine")}
            glyph={<Icon name="server" class={GLYPH} />}
            onPress={() => props.onOpenPicker("machine")}
          />
        )}
      </If>
      <Trigger
        testID={id("project")}
        part={project()}
        folded={folded().has("project")}
        clippedWidth={clippedWidth("project")}
        glyph={<ProjectIcon project={props.selectedProject} theme={props.theme ?? getDefaultTheme(colorScheme() === "dark")} />}
        onPress={() => props.onOpenPicker("project")}
      />
      <If when={branch()}>
        {(part) => (
          <Trigger
            testID={id("branch")}
            part={part()}
            folded={folded().has("branch")}
            clippedWidth={clippedWidth("branch")}
            glyph={<Icon name={branchIcon()} class={GLYPH} />}
            onPress={() => props.onOpenPicker("branch")}
          />
        )}
      </If>
      <DraftFolderTarget {...props.folderTarget} inRow testID={id("folder")} />
      <View class="ms-auto shrink-0 flex-row items-center gap-1" onLayout={({ bounds }) => trailingWidth.set(bounds.size.width)}>
        <MobileDraftsHerePicker {...props.draftsHere} testID={id("drafts")} />
        <DraftKindToggle {...props.draftKind} compact testID={id("kind")} />
      </View>
    </View>
  );
}
