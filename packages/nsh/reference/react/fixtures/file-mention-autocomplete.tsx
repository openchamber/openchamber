import { useEffect, useRef, useState, type RefObject } from "react";
import { OpenCode } from "@opencode/client";

import { FileMentionAutocomplete } from "@/components/chat/FileMentionAutocomplete";
import type { FileMentionHandle } from "@/components/chat/FileMentionAutocomplete";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { I18nProvider } from "@/lib/i18n";
import type { ProjectFileSearchHit } from "@/lib/opencode/client";
import { useConfigStore } from "@/stores/useConfigStore";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useFileSearchStore } from "@/stores/useFileSearchStore";
import { useFilesViewTabsStore } from "@/stores/useFilesViewTabsStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { SyncProvider } from "@/sync/sync-context";
import { createWebAPIs } from "../../../../web/src/api/index";

import {
  FILE_MENTION_DIRECTORY,
  FILE_MENTION_FRAME_HEIGHT,
  FILE_MENTION_QUERY_HEIGHT,
  fileMentionAgents,
  fileMentionAnswer,
  fileMentionAutocompleteStates,
  fileMentionProjectTabs,
  fileMentionSessions,
  type FileMentionAutocompleteState,
} from "../../../src/ui/file-mention-autocomplete.states";
import { Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://mention.test", fetch: () => new Promise<Response>(() => undefined) });

const KEYED_STATE = "file-mention-start";

const KEYS = new Set(["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"]);

const searchFiles = (_directory: string, query: string, _limit?: number, options?: { type?: "file" | "directory" }): Promise<ProjectFileSearchHit[]> => {
  const answer = fileMentionAnswer(query);
  if (answer === null) return new Promise(() => undefined);
  if (!answer) return Promise.resolve([]);
  return Promise.resolve([...(options?.type === "directory" ? answer.directories : answer.files)]);
};

const tagAll = (fixture: HTMLElement) => {
  for (const { id } of fileMentionAutocompleteStates) {
    const frame = fixture.querySelector(`[data-testid="${id}-frame"]`);
    const root = frame?.querySelector(".absolute");
    if (!root) continue;
    root.setAttribute("data-testid", id);
    root.querySelectorAll(".cursor-pointer").forEach((row, index) => {
      row.setAttribute("data-testid", `${id}-row-${index}`);
      row.querySelector("[aria-label]")?.setAttribute("data-testid", `${id}-row-${index}-label`);
    });
    root.querySelector("[data-mention-list]")?.setAttribute("data-testid", `${id}-list`);
    const status = root.querySelector("[data-mention-list]") ? null : root.querySelector(".typography-ui-label.text-muted-foreground");
    if (status) status.setAttribute("data-testid", status.querySelector('[aria-label]') ? `${id}-loading` : `${id}-empty`);
    const list = root.querySelector("[data-mention-list]");
    const more = list ? [...list.children].find((child) => child.classList.contains("py-1") && !child.classList.contains("cursor-pointer")) : null;
    more?.setAttribute("data-testid", `${id}-more-agents`);
    const footer = root.lastElementChild;
    if (footer?.classList.contains("border-t")) footer.setAttribute("data-testid", `${id}-hint`);
  }
};

function StateMention({ state, ready, keyed }: { state: FileMentionAutocompleteState; ready: boolean; keyed?: RefObject<FileMentionHandle | null> }) {
  const [query, setQuery] = useState(state.searchQuery);
  return (
    <div style={{ position: "relative", height: 40, width: "100%" }}>
      {state.typed ? (
        <input
          data-testid={`${state.id}-query`}
          aria-label={`${state.id} query`}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          style={{ width: "100%", height: FILE_MENTION_QUERY_HEIGHT }}
        />
      ) : null}
      {ready ? (
        <FileMentionAutocomplete
          ref={keyed}
          searchQuery={query}
          onFileSelect={() => undefined}
          onAgentSelect={() => undefined}
          onSessionSelect={state.listsSessions ? () => undefined : undefined}
          onClose={() => undefined}
        />
      ) : null}
    </div>
  );
}

export function FileMentionAutocompleteFixture() {
  const [ready, setReady] = useState(false);
  const [api] = useState(() => createWebAPIs());
  const keyed = useRef<FileMentionHandle>(null);
  useEffect(() => {
    useDirectoryStore.setState({ currentDirectory: FILE_MENTION_DIRECTORY });
    useProjectsStore.setState({ activeProjectId: null });
    useUIStore.setState({ isMobile: false });
    useConfigStore.setState({
      agents: fileMentionAgents.map((agent) => ({
        id: agent.name,
        name: agent.name,
        displayName: agent.displayName,
        description: agent.description,
        mode: agent.mode,
        hidden: false,
        request: { settings: {}, headers: {}, body: {} },
        permissions: [],
      })),
    });
    useFileSearchStore.setState({ invalidateDirectory: () => undefined, searchFiles });
    useFilesViewTabsStore.setState({ byRoot: { [FILE_MENTION_DIRECTORY]: { ...fileMentionProjectTabs, openPaths: [...fileMentionProjectTabs.openPaths] } } });
    useGlobalSessionsStore.setState({ hasLoaded: true, status: "ready", activeSessions: [...fileMentionSessions], archivedSessions: [] });
    const onKey = (event: KeyboardEvent) => {
      if (!KEYS.has(event.key)) return;
      event.preventDefault();
      keyed.current?.handleKeyDown(event.key);
    };
    document.addEventListener("keydown", onKey);
    setReady(true);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  return (
    <SyncProvider sdk={sdk} directory="">
      <I18nProvider>
        <RuntimeAPIContext.Provider value={api}>
          <Tagger apply={tagAll} />
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
            {fileMentionAutocompleteStates.map((state) => (
              <div
                key={state.id}
                dir={state.direction}
                data-testid={`${state.id}-frame`}
                style={{ width: state.width, height: FILE_MENTION_FRAME_HEIGHT, display: "flex", flexDirection: "column", justifyContent: "flex-end" }}
              >
                <StateMention state={state} ready={ready} keyed={state.id === KEYED_STATE ? keyed : undefined} />
              </div>
            ))}
          </div>
        </RuntimeAPIContext.Provider>
      </I18nProvider>
    </SyncProvider>
  );
}
