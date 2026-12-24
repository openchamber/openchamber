import { signal, Text } from "nsh";

import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { SettingsPayload } from "@/lib/api/types";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";

export type MobileRowDisplayItemsProps = {
  testID?: string;
  pinnedInWork?: boolean;
  setPinnedInWork?: (pinned: boolean) => void | Promise<void>;
  detailedZoneRows?: boolean;
  setDetailedZoneRows?: (detailed: boolean) => void;
  worktreeNameByBranch?: boolean;
  setWorktreeNameByBranch?: (byBranch: boolean) => void;
  hasMachines?: boolean;
  groupedByProject?: boolean;
  splitByComputer?: boolean;
  setSplitByComputer?: (split: boolean) => void;
  showOtherMachines?: boolean;
  toggleOtherMachines?: () => void;
  showSubagentSessions?: boolean;
  setShowSubagentSessions?: (show: boolean) => void;
  saveDisplayPreferences?: (patch: DisplayPreferences) => void | Promise<void>;
};

type DisplayPreferences = Partial<Pick<SettingsPayload, "sidebarDetailedZoneRows" | "sidebarWorktreeNameByBranch" | "sidebarShowSubagentSessions" | "sidebarSplitByComputer">>;

type RowLabel =
  | "sessions.sidebar.header.displayMode.pinnedInWork"
  | "sessions.sidebar.header.displayMode.detailedZoneRows"
  | "sessions.sidebar.header.displayMode.worktreeNameByBranch"
  | "sessions.sidebar.header.displayMode.showSubagents"
  | "sessions.sidebar.header.displayMode.splitByComputer"
  | "sessions.sidebar.header.displayMode.showOtherMachines";

function DisplayItem(props: {
  testID?: string;
  labelKey: RowLabel;
  checked: boolean;
  onSelect: () => void;
}) {
  return (
    <DropdownMenuItem
      testID={props.testID}
      accessibilityLabel={t(props.labelKey)}
      class="min-h-10 items-center justify-between"
      closeOnSelect
      onSelect={props.onSelect}
    >
      <Text class="shrink">{t(props.labelKey)}</Text>
      {props.checked ? (
        <Icon name="check" class="size-4 shrink-0 text-primary" testID={props.testID ? `${props.testID}-check` : undefined} />
      ) : null}
    </DropdownMenuItem>
  );
}

export function MobileRowDisplayItems(props: MobileRowDisplayItemsProps) {
  const localDetailed = signal(true);
  const localBranchNames = signal(false);
  const localSubagents = signal(true);
  const detailed = () => props.detailedZoneRows ?? localDetailed();
  const branchNames = () => props.worktreeNameByBranch ?? localBranchNames();
  const subagents = () => props.showSubagentSessions ?? localSubagents();
  const id = (row: string) => props.testID ? `${props.testID}-${row}` : undefined;
  const save = (patch: DisplayPreferences) => {
    const write = props.saveDisplayPreferences;
    if (write) void write(patch);
    else void getRegisteredRuntimeAPIs()?.settings.save(patch).catch(() => undefined);
  };

  return (
    <>
      {props.hasMachines && props.groupedByProject ? (
        <DisplayItem
          testID={id("split-by-computer")}
          labelKey="sessions.sidebar.header.displayMode.splitByComputer"
          checked={props.splitByComputer === true}
          onSelect={() => {
            const next = props.splitByComputer !== true;
            props.setSplitByComputer?.(next);
            save({ sidebarSplitByComputer: next });
          }}
        />
      ) : null}
      {useUIStore((state) => state.sessionWorkEnabled) ? (
        <DisplayItem
          testID={id("pinned-in-work")}
          labelKey="sessions.sidebar.header.displayMode.pinnedInWork"
          checked={props.pinnedInWork ?? false}
          onSelect={() => { void props.setPinnedInWork?.(!props.pinnedInWork); }}
        />
      ) : null}
      <DisplayItem
        testID={id("detailed")}
        labelKey="sessions.sidebar.header.displayMode.detailedZoneRows"
        checked={detailed()}
        onSelect={() => {
          const next = !detailed();
          (props.setDetailedZoneRows ?? localDetailed.set)(next);
          save({ sidebarDetailedZoneRows: next });
        }}
      />
      <DisplayItem
        testID={id("branch-names")}
        labelKey="sessions.sidebar.header.displayMode.worktreeNameByBranch"
        checked={branchNames()}
        onSelect={() => {
          const next = !branchNames();
          (props.setWorktreeNameByBranch ?? localBranchNames.set)(next);
          save({ sidebarWorktreeNameByBranch: next });
        }}
      />
      <DisplayItem
        testID={id("subagents")}
        labelKey="sessions.sidebar.header.displayMode.showSubagents"
        checked={subagents()}
        onSelect={() => {
          const next = !subagents();
          (props.setShowSubagentSessions ?? localSubagents.set)(next);
          save({ sidebarShowSubagentSessions: next });
        }}
      />
      {props.hasMachines ? (
        <DisplayItem
          testID={id("machines")}
          labelKey="sessions.sidebar.header.displayMode.showOtherMachines"
          checked={props.showOtherMachines !== false}
          onSelect={() => props.toggleOtherMachines?.()}
        />
      ) : null}
    </>
  );
}
