import { View } from "nsh";

import { useOverview } from "@/components/chat/column/useOverview";
import { useLeadVisible } from "@/hooks/useLeadOverview";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../../lib/i18n";
import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { ContextPanelHeaderToolbar } from "../../ui/context-panel-header-slot";
import { PanelViewHeader } from "../../ui/panel-view-header";
import { SubagentsSurface } from "../surfaces/subagents";
import type { SurfaceProps } from "../surfaces/types";
import { leadDigest, type LeadTarget } from "./lead-digest";
import { LeadOverview } from "./lead-overview";
import { LeadSettings } from "./lead-settings";
import { agentsShownFor, leadTarget, leadTargetKey } from "./lead-view";

const AGENTS = { id: "agents", icon: "ai-agent", labelKey: "contextPanel.mode.subagents" } as const;
const PANEL_TABS = [{ id: "overview", icon: "lead", labelKey: "overview.title" }, AGENTS] as const;
const DRAWER_TABS = [{ id: "overview", icon: "stack", labelKey: "chat.questionCard.summaryTab" }, AGENTS] as const;

export function LeadPanel(props: LeadTarget & {
  place: "panel" | "drawer" | "dialog";
  onLeave?: () => void;
  testID?: string;
}) {
  const target: LeadTarget = { sessionId: props.sessionId, directory: props.directory, owner: props.owner };
  const drawer = props.place === "drawer";
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const agents = () => agentsShownFor() === target.owner;
  const visible = useHook(() => useLeadVisible());
  const state = leadDigest(target, () => visible() && !agents());
  const overview = useHook(() => useOverview({
    sessionId: target.sessionId, directory: target.directory, agents: agents(), digestAt: state.digest()?.updatedAt, sent: state.sent(),
  }));
  const title = select(useGlobalSessionsStore, (store) => store.entityById.get(target.sessionId)?.title);
  const tabs = () => (
    <PanelViewHeader testID={id("tabs")} tabs={drawer ? DRAWER_TABS : PANEL_TABS} selected={agents() ? "agents" : "overview"}
      label={t("sessions.sidebar.session.leadMark")} title={drawer ? undefined : title()}
      onSelect={(next) => agentsShownFor.set(next === "agents" ? target.owner : null)}>
      <LeadSettings testID={id("settings")} overview={overview()} />
    </PanelViewHeader>
  );
  return (
    <View testID={props.testID} class="h-full min-h-0 flex-col">
      {props.place === "dialog"
        ? <View class="min-w-0 shrink-0 flex-row py-2 ps-2 pe-12">{tabs()}</View>
        : <ContextPanelHeaderToolbar>{tabs()}</ContextPanelHeaderToolbar>}
      <If when={agents()} else={(
        <LeadOverview testID={id("overview")} {...target} state={state} overview={overview()} summaryTab={drawer} onNavigate={props.onLeave} />
      )}>
        <SubagentsSurface testID={id("agents")} sessionId={target.sessionId} directory={target.directory} />
      </If>
    </View>
  );
}

export function LeadSurface(props: SurfaceProps & { onLeave?: () => void }) {
  const sessionId = select(useSessionUIStore, (state) => state.currentSessionId);
  const target = leadTarget(sessionId, () => props.directory);
  return (
    <Each of={[target()]} key={leadTargetKey}>
      {(shown) => {
        const current = shown();
        return current
          ? <LeadPanel testID={props.testID ?? "lead"} place={props.onLeave ? "drawer" : "panel"} {...current} onLeave={props.onLeave} />
          : <SubagentsSurface testID={props.testID} directory={props.directory} />;
      }}
    </Each>
  );
}
