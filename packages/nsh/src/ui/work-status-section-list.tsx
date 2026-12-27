import { cleanup, computed, effect, View } from "nsh";
import type { JSX } from "nsh";
import type { GuestStatusActionEvent } from "@openchamber/sdk";

import { isExtensionSectionId, isWorkStatusSectionVisible } from "@/components/chat/work-status/sections";
import type { WorkStatusPanelSectionId, WorkStatusSectionId } from "@/components/chat/work-status/sections";
import type { WorkStatusSectionLayout } from "@/components/chat/work-status/useWorkStatusSectionLayout";
import type { InstalledGuest } from "@/lib/guests/types";

import { liveProps } from "./live-props";
import { WorkStatusContextSection } from "./work-status-context-section";
import { WorkStatusExtensionSection } from "./work-status-extension-section";
import { WorkStatusGoalRow } from "./work-status-goal-row";
import { createWorkStatusLead, WorkStatusLeadProvider } from "./work-status-lead";
import { WorkStatusMcpSection } from "./work-status-mcp-section";
import { WorkStatusPinnedSection } from "./work-status-pinned-section";
import { WorkStatusPrimaryGroup } from "./work-status-primary-group";
import { WorkStatusSubagentsSection } from "./work-status-subagents-section";
import { WorkStatusTasksSection } from "./work-status-tasks-section";
import { WorkStatusTelemetrySection } from "./work-status-telemetry-section";
import { WorkStatusUsageSection } from "./work-status-usage-section";
import { WorkStatusWorkflowsSection } from "./work-status-workflows-section";

type SessionProps = "sessionId" | "directory" | "testID";
type SectionInputs = {
  primary?: Omit<Parameters<typeof WorkStatusPrimaryGroup>[0], SessionProps | "showSession" | "showRepository" | "goalRow" | "children">;
  goal?: Omit<Parameters<typeof WorkStatusGoalRow>[0], SessionProps>;
  usage?: Omit<Parameters<typeof WorkStatusUsageSection>[0], SessionProps | "visible">;
  telemetry?: Omit<Parameters<typeof WorkStatusTelemetrySection>[0], SessionProps>;
  subagents?: Omit<Parameters<typeof WorkStatusSubagentsSection>[0], SessionProps>;
  tasks?: Omit<Parameters<typeof WorkStatusTasksSection>[0], SessionProps>;
  workflows?: Omit<Parameters<typeof WorkStatusWorkflowsSection>[0], SessionProps>;
  mcp?: Omit<Parameters<typeof WorkStatusMcpSection>[0], SessionProps>;
  pinned?: Omit<Parameters<typeof WorkStatusPinnedSection>[0], SessionProps>;
  context?: Omit<Parameters<typeof WorkStatusContextSection>[0], SessionProps>;
  extension?: (guest: InstalledGuest, sessionId: string | null, directory: string | null) => Omit<Parameters<typeof WorkStatusExtensionSection>[0], SessionProps | "guest">;
};

export type WorkStatusSectionListProps = {
  sessionId: string | null;
  directory: string | null;
  repositoryEnabled: boolean;
  layout: WorkStatusSectionLayout;
  visible?: boolean;
  observeSessionRecord?: (sessionId: string) => void | (() => void);
  sections?: SectionInputs;
  testID?: string;
};

export function WorkStatusSectionList(props: WorkStatusSectionListProps) {
  let mounted = true;
  cleanup(() => { mounted = false; });
  const shown = (id: WorkStatusPanelSectionId) => isWorkStatusSectionVisible(props.layout.hiddenSections, id);
  const visible = () => props.visible ?? true;
  const order = computed(() => props.layout.sectionOrder.filter(shown));
  const leadSlot = createWorkStatusLead(order);
  const sessionScope = computed(() => ({ session: props.sessionId, directory: props.directory }));
  const contextDemand = computed(() => visible() && shown("contextSources") ? props.sessionId : null);
  const part = (suffix: string) => props.testID ? `${props.testID}-${suffix}` : undefined;
  effect(() => {
    const session = contextDemand();
    if (session) return props.observeSessionRecord?.(session);
  });
  const secondary = {
    usage: () => <WorkStatusUsageSection {...liveProps(() => props.sections?.usage ?? {})} visible={visible()} directory={props.directory} testID={part("usage")} />,
    telemetry: () => <WorkStatusTelemetrySection {...liveProps(() => props.sections?.telemetry ?? {})} sessionId={props.sessionId} directory={props.directory} testID={part("telemetry")} />,
    subagents: () => <WorkStatusSubagentsSection
      rows={props.sections?.subagents?.rows}
      openSubagentsPanel={props.sections?.subagents?.openSubagentsPanel}
      openChildSession={props.sections?.subagents?.openChildSession}
      sessionId={props.sessionId}
      directory={props.directory}
      testID={part("subagents")}
    />,
    tasks: () => <WorkStatusTasksSection {...liveProps(() => props.sections?.tasks ?? {})} sessionId={props.sessionId} testID={part("tasks")} />,
    workflows: () => <WorkStatusWorkflowsSection {...liveProps(() => props.sections?.workflows ?? {})} sessionId={props.sessionId} directory={props.directory} testID={part("workflows")} />,
    mcp: () => <WorkStatusMcpSection
      resolvedDirectory={props.sections?.mcp?.resolvedDirectory}
      mcpStatus={props.sections?.mcp?.mcpStatus}
      touch={props.sections?.mcp?.touch}
      ensureFresh={props.sections?.mcp?.ensureFresh}
      setEnabled={props.sections?.mcp?.setEnabled}
      connect={props.sections?.mcp?.connect}
      sessionId={props.sessionId}
      directory={props.directory}
      testID={part("mcp")}
    />,
    pinned: () => <WorkStatusPinnedSection {...liveProps(() => props.sections?.pinned ?? {})} sessionId={props.sessionId} directory={props.directory} testID={part("pinned")} />,
    contextSources: () => <WorkStatusContextSection {...liveProps(() => props.sections?.context ?? {})} sessionId={props.sessionId} directory={props.directory} testID={part("contextSources")} />,
  } satisfies Record<Exclude<WorkStatusSectionId, "session" | "repository">, () => JSX.Element>;

  const renderSection = (id: WorkStatusPanelSectionId, primary: { session: JSX.Element; repository: JSX.Element }) => {
    if (isExtensionSectionId(id)) {
      const guest = props.layout.extensionSections.byId.get(id);
      if (!guest) return null;
      const scope = sessionScope();
      const { session, directory } = scope;
      const data = props.sections?.extension?.(guest, session, directory);
      const view = data?.guestView;
      const current = () => {
        const active = props.layout.extensionSections.byId.get(id);
        return mounted && sessionScope() === scope
          && shown(id) && order().includes(id) && active?.id === guest.id
          && active.storageId === guest.storageId && active.revision === guest.revision
          && active.version === guest.version && active.statusSource?.path === guest.statusSource?.path;
      };
      const postAction = view?.postAction;
      return (
        <WorkStatusExtensionSection
          {...data}
          guestView={view ? {
            ...view,
            refresh: async () => {
              if (current()) await view.refresh?.();
            },
            postAction: postAction ? async (event: GuestStatusActionEvent) => {
              if (!current()) return { ok: true };
              const result = await postAction(event);
              return current() ? result : { ok: true };
            } : undefined,
          } : undefined}
          guest={guest}
          directory={directory}
          sessionId={session}
          testID={part(id)}
        />
      );
    }
    return id === "session" || id === "repository" ? primary[id] : secondary[id]();
  };
  // A spread is read once when the group mounts, so each field is its own
  // prop: data that arrives after mount (messages, git status) reaches the group.
  const inputs = () => props.sections?.primary;
  return (
    <WorkStatusPrimaryGroup
      draftSpace={inputs()?.draftSpace}
      gitDirectory={inputs()?.gitDirectory}
      gitStatus={inputs()?.gitStatus}
      statusPending={inputs()?.statusPending}
      spaceName={inputs()?.spaceName}
      machineMark={inputs()?.machineMark}
      projectLabel={inputs()?.projectLabel}
      prSummary={inputs()?.prSummary}
      prDescriptor={inputs()?.prDescriptor}
      sessionMessages={inputs()?.sessionMessages}
      contextLimit={inputs()?.contextLimit}
      costRollup={inputs()?.costRollup}
      costSettings={inputs()?.costSettings}
      usageTone={inputs()?.usageTone}
      warming={inputs()?.warming}
      isVSCode={inputs()?.isVSCode}
      mobile={inputs()?.mobile}
      openTrackerItem={inputs()?.openTrackerItem}
      leaveWorkStatus={inputs()?.leaveWorkStatus}
      openExternalUrl={inputs()?.openExternalUrl}
      sessionId={props.sessionId}
      directory={props.directory}
      showSession={shown("session")}
      showRepository={props.repositoryEnabled && shown("repository")}
      goalRow={<WorkStatusGoalRow
        sessionGoal={props.sections?.goal?.sessionGoal}
        objectiveContent={props.sections?.goal?.objectiveContent}
        goalCheckAvailable={props.sections?.goal?.goalCheckAvailable}
        onSetGoalStatus={props.sections?.goal?.onSetGoalStatus}
        setSessionGoal={props.sections?.goal?.setSessionGoal}
        clearSessionGoal={props.sections?.goal?.clearSessionGoal}
        sessionId={props.sessionId}
        directory={props.directory}
        testID={part("goal")}
      />}
      testID={part("primary")}
    >
      {(primary: { session: JSX.Element; repository: JSX.Element }) => (
        <View class="flex-col gap-5">
          <Each of={order()} key={(id) => id}>{(id) => <WorkStatusLeadProvider value={leadSlot(id())}>{() => renderSection(id(), primary)}</WorkStatusLeadProvider>}</Each>
        </View>
      )}
    </WorkStatusPrimaryGroup>
  );
}
