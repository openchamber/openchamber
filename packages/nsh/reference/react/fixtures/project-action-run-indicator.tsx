import { useEffect, useState } from "react";

import { ProjectActionAgentBadge, ProjectActionRunIndicator } from "@/components/layout/ProjectActionRunIndicator";
import { Button } from "@/components/ui/button";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { useTerminalStore } from "@/stores/useTerminalStore";

import { agentRun, manualRun, projectActionRunIndicatorLocale, projectActionRunIndicatorStates } from "../../../src/ui/project-action-run-indicator.states";
import { Tag } from "./tag";

export function ProjectActionRunIndicatorFixture() {
  const [ready, setReady] = useState(false);
  const [attributed, setAttributed] = useState(true);
  const lifecycle = new URLSearchParams(location.search).get("case") === "project-action-run-indicator-attribution-changed";

  useEffect(() => {
    let mounted = true;
    const terminal = useTerminalStore.getState();
    const { locale, dictionary } = useI18nStore.getState();
    for (const run of [agentRun, manualRun]) {
      terminal.createTab(run.directory, run.tabId);
      terminal.setTabPurpose(run.directory, run.tabId, {
        type: "project-action",
        actionId: run.actionId,
        executionId: run.executionId,
        agentSessionId: run === agentRun ? "fixture-agent" : undefined,
      });
    }
    void useI18nStore.getState().setLocale(projectActionRunIndicatorLocale).then((loaded) => {
      if (mounted) setReady(loaded);
    });
    return () => {
      mounted = false;
      terminal.removeDirectory(agentRun.directory);
      useI18nStore.setState({ locale, dictionary });
    };
  }, []);

  if (!ready) return null;

  return (
    <I18nProvider>
      <div className="project-action-indicator-fixture" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        <style>{".project-action-indicator-fixture svg.animate-spin { animation-play-state: paused !important; }"}</style>
        {projectActionRunIndicatorStates.filter(({ id }) => !lifecycle || id === "project-action-run-indicator-running-large").map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ display: "flex", alignItems: "center", width, minHeight: 16, gap: 4 }}>
            <Tag id={`${id}-badge`}>
              <ProjectActionAgentBadge run={props.run} />
            </Tag>
            <Tag id={id}>
              <ProjectActionRunIndicator {...props} />
            </Tag>
          </div>
        ))}
        {lifecycle ? <Button size="xs" data-testid="project-action-run-indicator-source" onClick={() => {
          useTerminalStore.getState().setTabPurpose(agentRun.directory, agentRun.tabId, {
            type: "project-action", actionId: agentRun.actionId, executionId: agentRun.executionId,
            agentSessionId: attributed ? undefined : "fixture-agent",
          });
          setAttributed(!attributed);
        }}>Toggle agent attribution</Button> : null}
      </div>
    </I18nProvider>
  );
}
