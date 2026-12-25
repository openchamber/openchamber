import { cleanup, host, platform, signal, View } from "nsh";

import { applyLocale, locale, showLocale, t } from "../../src/lib/i18n";
import { bridgeRuntimeAPIs } from "../../src/state/runtime-apis-bridge";
import { Button } from "../../src/ui/button";
import { WorktreeWorkRow, type WorktreeWork } from "../../src/ui/worktree-work-row";
import { machineBranch, machineTitle, project, rowMarks, worktreeWorkRowExtraStates, worktreeWorkRowStates, type WorktreeWorkRowFixtureState } from "../../src/ui/worktree-work-row.states";
import { probe } from "../probe";

const LINKED: WorktreeWork["refs"]["issueItems"] = [118826, 42].map((number) => ({
  key: `acme/app#${number}`, icon: "record-circle", label: `#${number}`, text: `#${number}`, title: `Linked issue ${number}`, url: `https://github.com/acme/app/issues/${number}`,
}));
const issuesOf = (): WorktreeWork["refs"]["issueItems"] => host.params.refs === "true" ? LINKED : [];

const workOf = (state: WorktreeWorkRowFixtureState): WorktreeWork => {
  const meta = state.group.worktree;
  const machine = state.group.machine ?? null;
  const branch = state.group.branch ?? (machine ? machineBranch : null);
  const branchFirst = state.branchFirst === true;
  const title = meta?.title ?? (machine ? machineTitle : null);
  const removing = state.variant === "removing";
  const sessions = state.group.sessions.map(({ session }) => session);
  const label = (branchFirst ? branch ?? title : title ?? branch) ?? state.group.label;
  return {
    worktree: meta,
    space: null,
    spaceName: null,
    machineLocation: machine,
    unavailable: state.directoryUnavailable ? t("sessions.sidebar.machines.reach.unreachable") : null,
    canRename: !machine || Boolean(meta && branch),
    canNewChat: !state.directoryUnavailable,
    directory: state.group.directory,
    openDirectory: state.group.directory,
    lead: null,
    worktreeRemoving: removing,
    sessions,
    project: state.variant ? project : null,
    projectLabel: state.variant ? project.label : null,
    refs: { prSummary: null, prColor: undefined, prStatusLabel: "", prReference: "", prLabel: undefined, prLinks: [], issueItems: issuesOf(), primaryIssue: issuesOf()[0] ?? null },
    sessionWorkEnabled: true,
    inWork: false,
    selected: state.variant === "selected",
    title,
    branch,
    label,
    secondName: [title, branch, sessions[0]?.title].find((name) => name && name !== label) ?? null,
    finishing: false,
    canArchive: Boolean(meta && !removing),
    canDeleteWorktree: Boolean(meta && !removing),
    pinned: meta?.pinnedAt !== undefined,
    canPin: Boolean(meta && !removing),
    workAction: sessions.length > 0,
    activityState: null,
    runningSessionId: null,
    durationSessionId: null,
    hasUnread: false,
    canMarkUnread: false,
    toggleRead: probe(`${state.id}:toggleRead`),
    open: probe(`${state.id}:open`),
    newChat: probe(`${state.id}:newChat`),
    saveTitle: (next) => {
      probe(`${state.id}:saveTitle:${next}`)();
      return Promise.resolve();
    },
    setPin: (pin) => {
      probe(`${state.id}:setPin:${pin}`)();
      return Promise.resolve();
    },
    pinList: null,
    finish: (archive) => {
      probe(`${state.id}:finish:${archive}`)();
      return Promise.resolve();
    },
    toggleWork: probe(`${state.id}:toggleWork`),
  };
};

bridgeRuntimeAPIs();

function Fixture({ states }: { states: readonly WorktreeWorkRowFixtureState[] }) {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const ready = signal(!states.some((state) => state.direction === "rtl"));
  const inScope = signal(true);
  const chats = signal(0);
  const redrawAfter = Number(host.params.redrawAfter);
  if (redrawAfter) {
    const timer = setTimeout(() => chats.set(1), redrawAfter);
    cleanup(() => clearTimeout(timer));
  }
  const collapsed = signal(new Set(states.filter((state) => state.collapsed).map((state) => state.id)));
  if (!ready()) {
    const previousLocale = locale();
    let active = true;
    void showLocale("ar").then((loaded) => { if (active) ready.set(loaded); });
    cleanup(() => { active = false; applyLocale(previousLocale); });
  }
  return (
    <View testID="fixture" class="self-start items-start gap-2 bg-background p-4 text-foreground">
      {states.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          {state.variant === "scoped" ? <Button testID={`${state.id}-change-scope`} label="Exclude project" onPress={() => inScope.set(false)} /> : null}
          {() => ready() ? <WorktreeWorkRow
            testID={state.id}
            group={state.group}
            groupKey={state.group.id}
            projectId={state.variant ? project.id : null}
            depth={state.depth}
            detailed={state.detailed}
            mixed={false}
            inPinnedZone={state.variant === "pinned-zone"}
            collapsed={collapsed().has(state.id)}
            empty={state.empty}
            alwaysShowActions={state.alwaysShowActions}
            mobileVariant={state.alwaysShowActions}
            onToggle={(key) => {
              const next = new Set(collapsed());
              if (next.has(state.id)) next.delete(state.id);
              else next.add(state.id);
              collapsed.set(next);
              probe(`${state.id}:onToggle:${key}`)();
            }}
            setSessionSwitcherOpen={() => undefined}
            work={{ ...workOf(state), hasUnread: chats() > 0 }}
            guestMarks={state.variant === "marks" ? rowMarks : state.variant === "scoped" && inScope() ? rowMarks.slice(1) : []}
            openGuestSurface={(request) => probe(`${state.id}:panel:${request.mode}:${request.directory}:${request.supported}`)()}
            openGuestUrl={(url) => probe(`${state.id}:url:${url}`)()}
            requestDelete={(request) => probe(`${state.id}:requestDelete:${request.worktree.branch}:${request.skipDialogIfSafe}`)()}
          /> : null}
        </View>
      ))}
    </View>
  );
}

export function WorktreeWorkRowFixture() {
  return <Fixture states={worktreeWorkRowStates} />;
}

export const worktreeWorkRowExtraFixtures = worktreeWorkRowExtraStates.map((state) => [state.id, () => <Fixture states={[state]} />] as const);
