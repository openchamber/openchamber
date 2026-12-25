import { host, signal, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { bridgeRuntimeAPIs } from "../../src/state/runtime-apis-bridge";
import { SessionGroupSection } from "../../src/ui/session-group-section";
import { sessionGroupFolder, sessionGroupIssueUrl, sessionGroupProject, sessionGroupProps, sessionGroupStateOf } from "../../src/ui/session-group-section.states";
import { probe } from "../probe";

export function SessionGroupSectionFixture() {
  bridgeRuntimeAPIs();
  const state = sessionGroupStateOf(String(host.params.state ?? ""));
  const initial = sessionGroupProps(state);
  const id = state.id;
  const collapsed = signal(initial.collapsedGroups);
  const folder = signal(state.folder ? sessionGroupFolder : null);
  const renaming = signal(initial.folderRename);
  const limit = signal<number | undefined>(undefined);
  const translated = state.direction === "rtl";
  const ready = signal(!translated);
  if (translated) void showLocale("ar").then(() => ready.set(true));
  const reference = { key: "issue", icon: "record-circle" as const, label: "#5028", text: "#5028", title: "Worktree issue", url: sessionGroupIssueUrl };
  const record = (action: string) => probe(`${id}:${action}`)();
  return (
    <View testID="fixture" class="self-start items-start bg-background p-4 text-foreground">
      <View testID={`${id}-frame`} style={{ width: state.width, direction: state.direction }}>
        {ready() ? (
          <SessionGroupSection
            {...initial}
            testID={id}
            collapsedGroups={collapsed()}
            onToggleCollapsedGroup={(key) => collapsed.set(collapsed().has(key) ? new Set() : new Set([key]))}
            folderProjection={folder() ? [{ folder: folder()!, scopeKey: sessionGroupProject.path, scopeDirectory: sessionGroupProject.path, nodes: [] }] : []}
            folderOwnerKey={sessionGroupProject.id}
            refs={state.branch === "reference" ? { prSummary: null, prColor: undefined, prStatusLabel: null, prReference: "", prLabel: undefined, prLinks: [], issueItems: [reference], primaryIssue: reference } : undefined}
            boardDirectory={sessionGroupProject.path}
            openTrackerItem={(url, directory) => record(`board:${directory}:${url}`)}
            bootstrap={state.branch === "loading" ? { kind: "loading" } : state.branch === "failed" ? {
              kind: "failed", message: t("sessions.sidebar.group.empty.initializationFailed"),
              retry: (priority, reason) => record(`retry:${priority}:${reason}`),
            } : undefined}
            setActiveProjectIdOnly={(projectId) => record(`project:${projectId}`)}
            setSessionSwitcherOpen={(open) => record(`switcher:${open}`)}
            openNewSessionDraft={(options) => record(`draft:${JSON.stringify(options)}`)}
            visibleSessionCount={limit()}
            showMoreGroupSessions={(groupKey, current, increment = 0) => {
              record(`more:${groupKey}:${current}:${increment}`);
              limit.set(current + increment);
            }}
            resetGroupSessionLimit={(groupKey) => {
              record(`fewer:${groupKey}`);
              limit.set(undefined);
            }}
            folderRename={renaming()}
            setFolderRenameDraft={(draft) => {
              const current = renaming();
              if (current) renaming.set({ ...current, draft });
            }}
            clearFolderRename={() => renaming.set(null)}
            renameFolder={(scopeKey, target, name) => {
              record(`rename:${scopeKey}:${target}:${name}`);
              const current = folder();
              if (current?.id === target) folder.set({ ...current, name });
            }}
            showDeletionDialog={false}
            deleteFolder={(scopeKey, target) => {
              record(`delete:${scopeKey}:${target}`);
              if (folder()?.id === target) folder.set(null);
            }}
          />
        ) : null}
      </View>
    </View>
  );
}
