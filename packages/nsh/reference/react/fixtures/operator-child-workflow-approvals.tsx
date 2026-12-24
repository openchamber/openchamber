import { useLayoutEffect, useState } from "react";

import { OperatorChildWorkflowApprovals } from "@/components/chat/workflows/OperatorChildWorkflowApprovals";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/uk";
import { useWorkflowRunsStore } from "@/lib/workflows/store";
import { buildGlobalSessionStructure } from "@/stores/globalSessionStructure";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";

import {
  approvalFixtureLocale,
  approvalFixtureRuns,
  operatorChildWorkflowApprovalsStates,
  type ApprovalFixtureState,
} from "../../../src/ui/operator-child-workflow-approvals.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id, shown } of operatorChildWorkflowApprovalsStates) {
    const column = root.querySelector(`[data-testid="${id}-frame"] > .chat-message-column`);
    column?.setAttribute("data-testid", id);
    column?.querySelectorAll("[data-operator-child-workflow]").forEach((row, index) => {
      const runId = shown[index];
      if (!runId) return;
      row.firstElementChild?.setAttribute("data-testid", `${id}-${runId}-proposer`);
      const card = row.querySelector('[data-component="workflow-run"]');
      const cardId = `${id}-${runId}-card`;
      card?.setAttribute("data-testid", cardId);
      card?.querySelector(":scope > div:first-child > button")?.setAttribute("data-testid", `${cardId}-name`);
      card?.querySelector(":scope > div:first-child > span:last-child")?.setAttribute("data-testid", `${cardId}-state`);
      card?.querySelector(":scope > p")?.setAttribute("data-testid", `${cardId}-description`);
      const actions = card?.querySelectorAll(":scope > div:last-child button");
      actions?.[0]?.setAttribute("data-testid", `${cardId}-approve`);
      actions?.[1]?.setAttribute("data-testid", `${cardId}-decline`);
    });
  }
}

function ApprovalCase({ state }: { state: ApprovalFixtureState }) {
  return (
    <div
      data-testid={`${state.id}-frame`}
      data-chat-width={state.chatWidth}
      dir={state.direction}
      style={{ display: "flex", flexDirection: "column", width: state.width }}
    >
      <OperatorChildWorkflowApprovals sessionId={state.id} />
    </div>
  );
}

export function OperatorChildWorkflowApprovalsFixture() {
  const [ready, setReady] = useState(false);
  const states = operatorChildWorkflowApprovalsStates;
  useLayoutEffect(() => {
    const { activeSessions, structure } = useGlobalSessionsStore.getState();
    const { bySession, load } = useWorkflowRunsStore.getState();
    const { agentWorkflowFeatureAvailable, agentWorkflowToolEnabled } = useUIStore.getState();
    const { locale, dictionary } = useI18nStore.getState();
    const sessions = states.flatMap((state) => state.sessions);
    useGlobalSessionsStore.setState({ activeSessions: sessions, structure: buildGlobalSessionStructure(sessions) });
    useWorkflowRunsStore.setState({
      bySession: Object.fromEntries(states.flatMap((state) =>
        Object.entries(approvalFixtureRuns(state)).map(([id, runs]) => [id, { runs, status: state.status }]),
      )),
      load: async () => {},
    });
    useUIStore.setState({ agentWorkflowFeatureAvailable: true, agentWorkflowToolEnabled: true });
    useI18nStore.setState({ locale: approvalFixtureLocale, dictionary: dict });
    setReady(true);
    return () => {
      useGlobalSessionsStore.setState({ activeSessions, structure });
      useWorkflowRunsStore.setState({ bySession, load });
      useUIStore.setState({ agentWorkflowFeatureAvailable, agentWorkflowToolEnabled });
      useI18nStore.setState({ locale, dictionary });
    };
  }, [states]);

  if (!ready) return null;
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 16 }}>
          <Tagger apply={tag} />
          {[states.slice(0, 3), states.slice(3)].map((group) => (
            <div key={group[0].id} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
              {group.map((state) => <ApprovalCase key={state.id} state={state} />)}
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
