import { useLayoutEffect, useState } from "react";

import { FolderGoneMoveButton } from "@/components/chat/SessionFolderMissingRow";
import { RuntimeAPIProvider } from "@/contexts/RuntimeAPIProvider";
import { getRegisteredRuntimeAPIs, registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { I18nProvider } from "@/lib/i18n";
import { applyNodeMarks, parseNodeMarks } from "@/lib/locations/nodes-store";
import { opencodeClient } from "@/lib/opencode/client";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { createWebAPIs } from "../../../../web/src/api";
import { folderGoneChild, folderGoneMoveStates, folderGoneRoot, goneCheckout, goneDestination, goneNodeId, goneRemote, goneSession } from "../../../src/ui/use-folder-gone-move.states";
import { PortalsInFixture } from "./portals";
import { Tag, Tagger } from "./tag";

export function UseFolderGoneMoveFixture() {
  const [apis] = useState(createWebAPIs);
  const [mounted, setMounted] = useState(false);
  useLayoutEffect(() => {
    const previousAPI = getRegisteredRuntimeAPIs();
    const previousRead = opencodeClient.getActiveSessionStatuses;
    const pending: Array<() => void> = [];
    opencodeClient.getActiveSessionStatuses = () => new Promise((resolve) => pending.push(() => resolve(null)));
    registerRuntimeAPIs(apis);
    useDirectoryStore.setState({ homeDirectory: "/home/fixture" });
    useProjectsStore.setState({ projects: [{ id: "project", path: goneDestination, label: "Destination" }] });
    const sessions = [
      folderGoneRoot,
      folderGoneChild,
      ...folderGoneMoveStates.flatMap(({ sessionId, directory }) => sessionId && sessionId !== folderGoneRoot.id && sessionId !== "missing-session" ? [goneSession(sessionId, directory)] : []),
    ];
    useGlobalSessionsStore.setState({ activeSessions: sessions, entityById: new Map(sessions.map((session) => [session.id, session])) });
    applyNodeMarks(parseNodeMarks([{
      id: goneNodeId,
      name: "Fixture machine",
      state: "complete",
      reach: "online",
      projects: [{ directory: goneCheckout, path: "/work/project", name: "Project", worktrees: [goneRemote] }],
    }]));
    setMounted(true);
    return () => {
      opencodeClient.getActiveSessionStatuses = previousRead;
      registerRuntimeAPIs(previousAPI);
      for (const finish of pending) finish();
    };
  }, [apis]);
  useLayoutEffect(() => {
    const tag = () => {
      const panel = document.querySelector('[data-slot="dialog-content"]');
      panel?.setAttribute("data-testid", "folder-gone-local-dialog");
      panel?.querySelector("button[aria-label='Close']")?.setAttribute("data-testid", "folder-gone-dialog-close");
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true });
    tag();
    return () => observer.disconnect();
  }, []);
  return (
    <RuntimeAPIProvider apis={apis}>
      <I18nProvider>
        <div className="flex w-[1060px] flex-wrap gap-3 bg-background p-4">
          {folderGoneMoveStates.map((state) => {
            const id = `folder-gone-${state.id}`;
            return (
              <div key={id} data-testid={`${id}-frame`} dir={"rtl" in state ? "rtl" : "ltr"} className="flex items-center px-3" style={{ width: state.width, height: 54 }}>
                {mounted ? <Tag id={`${id}-trigger`}><FolderGoneMoveButton sessionId={state.sessionId} directory={state.directory} busy={false} /></Tag> : null}
              </div>
            );
          })}
        </div>
        <Tagger apply={(root) => {
          for (const { id } of folderGoneMoveStates) {
            root.querySelector(`[data-testid="folder-gone-${id}-frame"] button`)?.setAttribute("data-testid", `folder-gone-${id}-action`);
          }
        }} />
        <PortalsInFixture />
      </I18nProvider>
    </RuntimeAPIProvider>
  );
}
