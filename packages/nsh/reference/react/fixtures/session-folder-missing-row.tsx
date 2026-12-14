import { useLayoutEffect, useState } from "react";

import { SessionFolderMissingRow } from "@/components/chat/SessionFolderMissingRow";
import { RuntimeAPIProvider } from "@/contexts/RuntimeAPIProvider";
import { getRegisteredRuntimeAPIs, registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { I18nProvider } from "@/lib/i18n";
import { applyNodeMarks, parseNodeMarks } from "@/lib/locations/nodes-store";
import { opencodeClient } from "@/lib/opencode/client";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { createWebAPIs } from "../../../../web/src/api";
import { checkout, folderMissingStates, localCheckout, missingNode, missingRemote, missingSession } from "../../../src/ui/session-folder-missing-row.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

export function SessionFolderMissingRowFixture() {
  const [apis] = useState(createWebAPIs);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const previousAPI = getRegisteredRuntimeAPIs();
    const previousRead = opencodeClient.getActiveSessionStatuses;
    const projects = useProjectsStore.getState();
    const originalSessions = useGlobalSessionsStore.getState();
    const pending: Array<() => void> = [];
    opencodeClient.getActiveSessionStatuses = () => new Promise((resolve) => pending.push(() => resolve(null)));
    registerRuntimeAPIs(apis);
    useProjectsStore.setState({ projects: [{ id: "fixture", path: localCheckout, label: "Fixture" }] });
    const sessions = folderMissingStates.flatMap((state) => [
      missingSession(state.id, state.directory), missingSession(`${state.id}-child`, state.directory, state.id),
    ]);
    useGlobalSessionsStore.setState({ activeSessions: sessions, entityById: new Map(sessions.map((session) => [session.id, session])) });
    applyNodeMarks(parseNodeMarks([{ id: missingNode, name: "Fixture runner", state: "complete", reach: "online",
      projects: [{ directory: checkout, path: "/project", name: "Fixture", worktrees: [missingRemote] }] }]));
    setReady(true);
    return () => {
      opencodeClient.getActiveSessionStatuses = previousRead;
      registerRuntimeAPIs(previousAPI);
      useProjectsStore.setState(projects, true);
      useGlobalSessionsStore.setState(originalSessions, true);
      for (const finish of pending) finish();
    };
  }, [apis]);
  useLayoutEffect(() => {
    const tag = () => document.querySelector('[data-slot="dialog-content"]')?.setAttribute("data-testid", "folder-missing-local-dialog");
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true });
    tag();
    return () => observer.disconnect();
  }, []);
  return (
    <RuntimeAPIProvider apis={apis}><I18nProvider>
      <div className="flex w-fit flex-col gap-3 bg-background p-4">
        {ready ? folderMissingStates.map((state) => {
          const id = `folder-missing-${state.id}`;
          return <div key={id} data-testid={`${id}-frame`} dir={"rtl" in state ? "rtl" : "ltr"} style={{ width: state.width }}>
            <SessionFolderMissingRow sessionId={state.id} directory={state.directory} busy={state.busy} />
          </div>;
        }) : null}
      </div>
      <Tagger apply={(root) => {
        for (const state of folderMissingStates) {
          const id = `folder-missing-${state.id}`;
          const row = root.querySelector(`[data-testid="${id}-frame"] > [role="group"]`);
          row?.setAttribute("data-testid", id);
          row?.querySelector("[title]")?.setAttribute("data-testid", `${id}-text`);
          const button = row?.querySelector("button");
          button?.setAttribute("data-testid", `${id}-action`);
          button?.parentElement?.setAttribute("data-testid", `${id}-action-trigger`);
        }
      }} />
      <PortalsInFixture />
    </I18nProvider></RuntimeAPIProvider>
  );
}
