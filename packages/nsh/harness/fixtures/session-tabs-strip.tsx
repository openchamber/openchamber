import { host, platform, Text, View } from "nsh";

import type { Session } from "@/lib/opencode/model";
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionTabsStore } from "@/stores/useSessionTabsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../../src/lib/i18n";
import { select } from "../../src/state/bind";
import { DropdownMenuItem } from "../../src/ui/dropdown-menu/dropdown-menu";
import { SessionTabsStrip } from "../../src/ui/session-tabs-strip";
import {
  SESSION_TABS_ACTIVE_ID,
  SESSION_TABS_ACTIVE_TITLE,
  SESSION_TABS_DIRECTORY,
  SESSION_TABS_MARKED_UNREAD_IDS,
  SESSION_TABS_PENDING_ID,
  SESSION_TABS_PREVIEW_ID,
  SESSION_TABS_QUESTION_ID,
  SESSION_TABS_RENAMING_ID,
  SESSION_TABS_RUNNING_ID,
  sessionTabsSessions,
  sessionTabsStripStates,
  sessionTabsTabIds,
} from "../../src/ui/session-tabs-strip.states";
import { probe } from "../probe";
import { bridgeUnitContexts } from "../unit-bridges";

let prepared = false;

function prepare() {
  if (prepared) return;
  prepared = true;
  useUIStore.setState({ sessionTabsPerWorkspace: false });
  useGlobalSessionsStore.setState({
    activeSessions: sessionTabsSessions,
    entityById: new Map(sessionTabsSessions.map((entry) => [entry.id, entry])),
    hasLoaded: true,
  });
  useProjectsStore.setState({ projects: [{ id: "project", path: SESSION_TABS_DIRECTORY }] });
  useSessionTabsStore.setState({ scope: "global", tabIds: sessionTabsTabIds, previewTabId: SESSION_TABS_PREVIEW_ID });
  useSessionUIStore.setState({ currentSessionId: SESSION_TABS_ACTIVE_ID, currentSessionDirectory: SESSION_TABS_DIRECTORY });
}

const hasMark = (session: Session) => SESSION_TABS_MARKED_UNREAD_IDS.includes(session.id);
const canBeUnread = (session: Session | undefined): session is Session => Boolean(session) && !session?.parentID && session?.time.archived === undefined;
const unseenTurn = (session: Session) => session.time.idle !== undefined && (session.time.viewed === undefined || session.time.viewed < session.time.idle);

function renderable() {
  const byId = new Map(useGlobalSessionsStore.getState().activeSessions.map((entry) => [entry.id, entry] as const));
  return { byId, ids: useSessionTabsStore.getState().tabIds.filter((tabId) => byId.has(tabId)) };
}

function closeSessionTab(sessionId: string) {
  const { tabIds, closeTab } = useSessionTabsStore.getState();
  if (!tabIds.includes(sessionId)) return;
  const { currentSessionId, setCurrentSession, openNewSessionDraft } = useSessionUIStore.getState();
  if (sessionId === currentSessionId) {
    const { byId, ids } = renderable();
    const index = ids.indexOf(sessionId);
    const neighbourId = ids[index + 1] ?? ids[index - 1] ?? null;
    const neighbour = neighbourId ? byId.get(neighbourId) : undefined;
    if (neighbour) setCurrentSession(neighbour.id, resolveGlobalSessionDirectory(neighbour));
    else openNewSessionDraft(undefined);
  }
  closeTab(sessionId);
}

function activateSessionTabByIndex(index: number) {
  const { byId, ids } = renderable();
  const tabId = ids.at(index);
  const session = tabId ? byId.get(tabId) : undefined;
  if (session) useSessionUIStore.getState().setCurrentSession(session.id, resolveGlobalSessionDirectory(session));
}

export function SessionTabsStripFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  bridgeUnitContexts(SESSION_TABS_DIRECTORY);
  prepare();
  const entities = select(useGlobalSessionsStore, (state) => state.entityById);

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {sessionTabsStripStates.map(({ id, width, direction, suppressActiveTabControls }) => (
        <View testID={`${id}-frame`} class="h-9 flex-row items-center" style={{ width, direction }}>
          <SessionTabsStrip
            testID={id}
            suppressActiveTabControls={suppressActiveTabControls}
            renderMenu={(args) => (
              <DropdownMenuItem accessibilityLabel={t("header.sessionTabs.closeTab")} onSelect={args.closeOtherTabs}>
                <Text>{t("header.sessionTabs.closeTab")}</Text>
              </DropdownMenuItem>
            )}
            sessionTurnActivity={(sessionId) => (sessionId === SESSION_TABS_RUNNING_ID ? "running" : null)}
            pendingRequest={(sessionId) =>
              sessionId === SESSION_TABS_PENDING_ID ? "permission" : sessionId === SESSION_TABS_QUESTION_ID ? "form" : null
            }
            isAiRenamePending={(sessionId) => sessionId === SESSION_TABS_RENAMING_ID}
            isSessionUnread={(sessionId) => {
              const session = entities().get(sessionId);
              return canBeUnread(session) && (unseenTurn(session) || hasMark(session));
            }}
            isSessionMarkedUnread={(sessionId) => {
              const session = entities().get(sessionId);
              return canBeUnread(session) && hasMark(session);
            }}
            closeSessionTab={(sessionId) => {
              probe(`${id}:close:${sessionId}`)();
              closeSessionTab(sessionId);
            }}
            activateSessionTabByIndex={activateSessionTabByIndex}
            toggleSessionRead={(sessionId, isUnread) => probe(`${id}:toggleRead:${sessionId}:${isUnread}`)()}
            openSessionInSidePanel={(sessionId, directory, title) => probe(`${id}:sidePanel:${sessionId}:${directory}:${title}`)()}
            registerCloseTabTarget={() => {
              probe(`${id}:registerCloseTarget`)();
              return () => {};
            }}
          >
            <Text class="max-w-full text-start text-[13px] font-medium leading-[16px]">{SESSION_TABS_ACTIVE_TITLE}</Text>
          </SessionTabsStrip>
        </View>
      ))}
    </View>
  );
}
