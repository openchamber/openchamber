import { host, platform, signal, View } from "nsh";

import { MOBILE_TREE_GEOMETRY } from "@/apps/mobileSidebar/mobileSidebarGeometry";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { setLocale, t } from "../../src/lib/i18n";
import { MobileSessionRow, type MobileRowSwipe } from "../../src/ui/mobile-session-row";
import {
  mobileSessionRowColumns,
  mobileSessionRowFixtureAction,
  mobileSessionRowFixtureMark,
  mobileSessionRowFixtureModel,
  mobileSessionRowFixtureProjects,
  mobileSessionRowStates,
} from "../../src/ui/mobile-session-row.states";
import { probe } from "../probe";

type State = typeof mobileSessionRowStates[number];

function Row({ state }: { state: State }) {
  const row = mobileSessionRowFixtureModel(state);
  const expanded = signal(row.expanded);
  const swipe = signal<MobileRowSwipe>({
    revealed: state.swipe === "revealed",
    armed: false,
    renaming: state.swipe === "renaming",
  });
  const child = row.node.children[0].session;
  const hasPermission = state.request === "permission" || state.request === "both" || state.request === "hidden-and-visible";
  const hasForm = state.request === "form" || state.request === "both";
  const open = (id: string, directory: string | null, project: string | null, close: () => void) => {
    probe(`open:${id}:${directory}:${project}`)();
    useSessionUIStore.setState({ currentSessionId: id });
    close();
  };
  const unavailable = state.place === "machine" ? t("sessions.sidebar.machines.reach.unreachable") : null;
  const refs = state.refs ? [7, 8].map((number) => ({
    key: `change-${number}`,
    icon: "git-pull-request" as const,
    label: `CR-${number}`,
    text: `CR-${number}`,
    title: "Change",
    url: `https://example.test/change/${number}`,
  })) : [];
  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width ?? 340, direction: state.direction }}>
      <MobileSessionRow
        testID={state.id}
        row={{ ...row, expanded: expanded() }}
        geometry={MOBILE_TREE_GEOMETRY}
        toggleParent={(key) => {
          probe(`toggle:${key}`)();
          expanded.set(!expanded());
        }}
        close={probe(`close:${state.id}`)}
        pendingRequests={{ hasPermission, hasForm }}
        openPendingRequest={(kind) => {
          if (kind === "form") probe(`reveal:page:${child.id}`)();
          open(child.id, child.directory, row.projectId, probe(`close:${state.id}`));
        }}
        showsOpenHiddenSession={state.active === "child" && useSessionUIStore((current) => current.currentSessionId === child.id)}
        unread={state.activity === "unread" || state.activity === "marked-unread"}
        markedUnread={state.activity === "marked-unread"}
        turnActivity={state.activity === "running" ? "running" : null}
        hasTurnDuration={state.activity === "unread"}
        aiRename={state.activity === "generating" ? {
          pending: true, disabled: true, hint: t("sessions.aiRename.generating"), run: () => {},
        } : undefined}
        pinned={state.pinned}
        folderGoneLabel={state.gone && !state.archived ? t("sessions.folderGone.mark") : null}
        machineActionUnavailable={unavailable}
        sessionsInWork={state.work && state.work !== "track" ? [row.node.session] : []}
        zoneProjectNames
        projectDirectoryName="project"
        refLines={refs}
        guestMarks={state.guest ? [mobileSessionRowFixtureMark] : []}
        guestActions={state.guest ? [mobileSessionRowFixtureAction] : []}
        runGuestAction={(entry) => probe(`guest:${row.node.session.id}:${entry.guest.id}:${entry.action.id}`)()}
        projectLeads={state.mode === "timeline" ? mobileSessionRowStates.filter((entry) => entry.lead).map((entry) => mobileSessionRowFixtureModel(entry).node.session) : []}
        leadActions={{
          setSessionLead: async (id, directory, lead) => { probe(`lead:${id}:${directory}:${lead}`)(); },
          handSessionToLead: async (id, leadId) => { probe(`hand:${id}:${leadId}`)(); },
          takeOverSession: async (id, directory) => { probe(`take-over:${id}:${directory}`)(); },
          openLeadAppearance: (session) => probe(`appearance:${session.id}`)(),
        }}
        swipe={swipe()}
        rowStore={{
          setRevealed: (key, revealed) => {
            probe(`swipe:${key}:${revealed}`)();
            swipe.set({ revealed, armed: false, renaming: false });
          },
          arm: (key) => {
            probe(`arm:${key}`)();
            swipe.set({ ...swipe(), armed: true });
          },
          startRename: (key) => {
            probe(`rename:${key}`)();
            swipe.set({ revealed: false, armed: false, renaming: true });
          },
          stopRename: () => swipe.set({ ...swipe(), renaming: false }),
        }}
        sessionActions={{
          openMobileSession: open,
          selectMobileSession: (session, project, close) => open(session.id, session.directory, project, close),
          renameMobileSession: async (id, title) => { probe(`title:${id}:${title}`)(); },
          runMobileSubtreeAction: async (action, session) => { probe(`${action}:${session.id}`)(); },
          toggleMobileSessionPin: (session, pinned) => probe(`pin:${session.id}:${pinned}`)(),
          toggleMobileSessionWork: async (session, work) => { probe(`work:${session.id}:${work.map((entry) => entry.id).join(",")}`)(); },
        }}
      />
    </View>
  );
}

export function MobileSessionRowFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  if (host.params.locale === "ar") void setLocale("ar");
  useUIStore.setState({ sessionWorkEnabled: true, sessionDoneHintEnabled: true });
  useProjectsStore.setState({ projects: mobileSessionRowFixtureProjects });
  useSessionUIStore.setState({ currentSessionId: "fixture-current" });
  useGlobalSessionsStore.setState({
    entityById: new Map(mobileSessionRowStates.map((state) => {
      const { session } = mobileSessionRowFixtureModel(state).node;
      return [session.id, session];
    })),
  });

  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 p-4">
      {mobileSessionRowColumns.map((column) => (
        <View class="items-start gap-1">
          {column.map((state) => <Row state={state} />)}
        </View>
      ))}
    </View>
  );
}
