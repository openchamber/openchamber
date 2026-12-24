import { host, signal, Text, View } from "nsh";

import { SortableProjectItem } from "../../src/ui/sortable-items";
import { FIXTURE_PROJECT_ICONS, pickerOptions, sortableItemsStates } from "../../src/ui/sortable-items.states";
import type { SortableItemsState } from "../../src/ui/sortable-items.states";
import { probe } from "../probe";

const resolveProjectIcon = (icon: string) =>
  icon === "rocket" || icon === "code" ? FIXTURE_PROJECT_ICONS[icon] : null;

function Item(props: { state: SortableItemsState }) {
  const { id, props: values, handlers, fileManager, folderMissing } = props.state;
  const openKey = signal<string | null>(values.menuOpen ? `project:${values.id}` : null);
  const call = (name: string) => probe(`${id}:${name}`);
  return (
    <SortableProjectItem
      testID={id}
      {...values}
      openSidebarMenuKey={openKey()}
      setOpenSidebarMenuKey={(key) => {
        probe(`${id}:menu-key:${key ?? "none"}`)();
        openKey.set(key);
      }}
      resolveProjectIcon={resolveProjectIcon}
      resolveProjectColor={(color) => color ?? null}
      onToggle={call("toggle")}
      onNewSession={call("new-session")}
      onNewLead={handlers.newLead ? call("new-lead") : undefined}
      onNewWorktreeSession={handlers.worktree ? call("new-worktree") : undefined}
      onManageWorktrees={handlers.manage ? call("worktrees") : undefined}
      onManageSpaces={handlers.manage ? call("spaces") : undefined}
      onOpenSourceBoard={handlers.manage || handlers.sourceBoard ? call("source-board") : undefined}
      onNewFolder={handlers.newFolder ? call("new-folder") : undefined}
      onOpenFolder={handlers.openFolder ? call("reveal") : undefined}
      fileManager={fileManager ?? "finder"}
      folderMissing={folderMissing}
      onRenameStart={handlers.rename ? call("edit") : undefined}
      onArchiveAll={handlers.archiveAll ? call("archive-all") : undefined}
      onClose={handlers.close ? call("close") : undefined}
      copyText={async (value) => {
        probe(`${id}:copy:${value}`)();
        return { ok: true };
      }}
      projectPickerOptions={handlers.picker ? pickerOptions : undefined}
      onProjectSelect={handlers.picker ? (projectId) => probe(`${id}:select:${projectId}`)() : undefined}
      statusIndicator={handlers.status ? <View testID={`${id}-status`} class="size-1.5 rounded-full bg-status-info" /> : null}
    >
      <View testID={`${id}-child`} class="h-7 flex-row items-center ps-4">
        <Text class="text-[13.5px] leading-[20px] text-muted-foreground">Session row</Text>
      </View>
    </SortableProjectItem>
  );
}

export function SortableItemsFixture() {
  const stateID = host.params.state;
  const states = stateID ? sortableItemsStates.filter(({ id }) => id === stateID) : sortableItemsStates;
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {states.map((state) => (
        <View testID={`${state.id}-frame`} class="bg-oc-shell ps-2.5 pe-2" style={{ width: state.width, direction: state.direction }}>
          <Item state={state} />
        </View>
      ))}
    </View>
  );
}
