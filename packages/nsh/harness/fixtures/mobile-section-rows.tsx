import { host, signal, View } from "nsh";

import { MOBILE_TREE_GEOMETRY } from "@/apps/mobileSidebar/mobileSidebarGeometry";
import { useProjectsStore } from "@/stores/useProjectsStore";

import {
  MobileFolderRow, MobileGroupHeader, MobileProjectHeader, MobileProjectsCaption, MobileStatusRow, MobileZoneHeader,
} from "../../src/ui/mobile-section-rows";
import type { MobileSidebarRows } from "../../src/ui/mobile-section-rows";
import { mobileSectionCases, mobileSectionColumns, mobileSectionProject, mobileSectionStates } from "../../src/ui/mobile-section-rows.states";
import type { MobileSectionState } from "../../src/ui/mobile-section-rows.states";
import { probe } from "../probe";

function FixtureRow({ state, rows }: { state: MobileSectionState; rows: MobileSidebarRows }) {
  const collapsed = signal("collapsed" in state.row && state.row.collapsed);
  const toggle = () => {
    collapsed.set(!collapsed());
    probe(`${state.id}-toggle`)();
  };
  const activity = "collapsedNodes" in state.row && state.row.collapsedNodes?.length ? "failed" : null;
  return () => {
    const { row, id } = state;
    switch (row.kind) {
      case "activity-header":
        return <MobileZoneHeader testID={id} row={{ ...row, collapsed: collapsed() }} collapsedActivity={activity} rows={rows} onToggle={toggle} />;
      case "caption":
        return <MobileProjectsCaption testID={id} row={{ ...row, collapsed: collapsed() }} collapsedActivity={activity} rows={rows} onToggle={toggle} />;
      case "project-header":
        return (
          <MobileProjectHeader
            testID={id}
            row={{ ...row, collapsed: collapsed() }}
            collapsedActivity={activity}
            rows={rows}
            label={row.section.project.label ?? row.section.project.normalizedPath}
            isRepo={state.repo ?? false}
            active={state.active ?? false}
            onToggle={toggle}
            onNewSession={probe(`${id}-new-session`)}
            onNewLead={probe(`${id}-new-lead`)}
            onRemove={state.removable ? probe(`${id}-removed`) : undefined}
            actions={{
              openProjectEdit: (projectId) => probe(`${id}-edit:${projectId}`)(),
              openNewWorktree: (projectId) => probe(`${id}-new-worktree:${projectId}`)(),
            }}
          />
        );
      case "group-header":
        return <MobileGroupHeader testID={id} row={{ ...row, collapsed: collapsed() }} geometry={MOBILE_TREE_GEOMETRY} rows={rows} onToggle={(key) => { probe(`${id}:${key}`)(); toggle(); }} />;
      case "folder-header":
        return <MobileFolderRow testID={id} row={{ ...row, collapsed: collapsed() }} geometry={MOBILE_TREE_GEOMETRY} rows={rows} toggleFolderCollapse={(folderId) => { probe(`${id}:${folderId}`)(); toggle(); }} />;
      case "status":
        return <MobileStatusRow testID={id} row={row} indent={28} machineName={state.machineName} onRetry={probe(`${id}-retry`)} onGrantAccess={probe(`${id}-grant`)} resumeOpenCodeFolder={(directory) => probe(`${id}:${directory}`)()} />;
    }
  };
}

export function MobileSectionRowsFixture() {
  const selected = mobileSectionStates.find(({ id }) => id === host.params.case);
  const cases = mobileSectionCases(selected?.id);
  useProjectsStore.setState({ projects: [mobileSectionProject] });
  const revealedKey = signal(cases.find((state) => state.revealed)?.row.key ?? null);
  const armedKey = signal(cases.find((state) => state.armed)?.row.key ?? null);
  const rows: MobileSidebarRows = {
    revealedKey,
    armedKey,
    setRevealed: (key, revealed) => {
      if (revealed || revealedKey() === key) {
        revealedKey.set(revealed ? key : null);
        armedKey.set(null);
      }
    },
    arm: (key) => armedKey.set(key),
  };
  return (
    <View testID="fixture" class="self-start flex-row items-start bg-background text-foreground">
      {mobileSectionColumns(cases).map((column) => (
        <View class="items-start">
          {column.map((state) => (
            <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
              <FixtureRow state={state} rows={rows} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
