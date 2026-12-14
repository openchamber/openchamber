import { host, platform, signal, Text, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { SessionSidebarFolderItem } from "../../src/ui/session-sidebar-folder-item";
import {
  folderActivitySteps,
  sessionSidebarFolderFixtureData,
  sessionSidebarFolderItemStates,
  sessionSidebarFolderItemUnit,
} from "../../src/ui/session-sidebar-folder-item.states";
import type { SessionSidebarFolderItemState } from "../../src/ui/session-sidebar-folder-item.states";
import { probe } from "../probe";

function FolderFrame({ state }: { state: SessionSidebarFolderItemState }) {
  const { id, props, direction, width, body, newSession } = state;
  const data = sessionSidebarFolderFixtureData(state);
  const collapsed = signal(props.isCollapsed);
  const renaming = signal(props.isRenaming ?? false);
  const draft = signal(props.renameDraft ?? "");
  const folder = signal(data.folder);
  const activityStep = signal(0);
  const drivesActivity = state.activity === "child-busy";
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <SessionSidebarFolderItem
        {...props}
        testID={id}
        folder={folder()}
        displayName={props.archivedBucket ? t("sessions.sidebar.grouping.archived") : undefined}
        sessions={data.sessions}
        activityNodes={data.activityNodes}
        collapsedActivityState={drivesActivity ? folderActivitySteps[activityStep()].collapsedActivityState : state.collapsedActivityState}
        isCollapsed={collapsed()}
        isRenaming={renaming()}
        renameDraft={draft()}
        onToggle={() => {
          probe(`${id}-toggle`)();
          collapsed.set(!collapsed());
        }}
        onRename={(name) => {
          probe(`${id}-rename`)();
          probe(`${id}-rename:${name}`)();
          folder.set({ ...folder(), name });
        }}
        onRenameDraftChange={(value) => {
          probe(`${id}-draft:${value}`)();
          draft.set(value);
        }}
        onRenameSave={() => {
          probe(`${id}-save`)();
          renaming.set(false);
        }}
        onRenameCancel={() => {
          probe(`${id}-cancel`)();
          renaming.set(false);
        }}
        onNewSession={newSession ? probe(`${id}-new`) : undefined}
        onDelete={probe(`${id}-delete`)}
        subFolderItems={body === "subfolder" || body === "both"
          ? <Text testID={`${id}-subfolder`} class="text-[13px] leading-5">Release plans</Text>
          : undefined}
      >
        <Text testID={`${id}-session`} class="text-[13px] leading-5">Child session</Text>
      </SessionSidebarFolderItem>
      {drivesActivity ? (
        <View
          testID={`${id}-advance`}
          role="button"
          class="h-7 self-start justify-center"
          onPress={() => activityStep.set(Math.min(activityStep() + 1, folderActivitySteps.length - 1))}
        >
          <Text class="text-[13px] leading-5">Advance activity</Text>
        </View>
      ) : null}
    </View>
  );
}

export function SessionSidebarFolderItemFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const selected = sessionSidebarFolderItemStates.find(({ id }) => id === host.params.state);
  const states = selected ? [selected] : sessionSidebarFolderItemStates;
  const ready = signal(selected?.id !== `${sessionSidebarFolderItemUnit}-rtl`);
  if (!ready()) void showLocale("ar").then((loaded) => ready.set(loaded));

  return (
    <View testID="fixture" class="self-start items-start gap-2 bg-background p-4 pt-12 text-foreground">
      {ready() ? states.map((state) => <FolderFrame state={state} />) : null}
    </View>
  );
}
