import { useLayoutEffect, useState } from "react";

import { ArchiveSessionsView } from "@/components/views/ArchiveView";
import { I18nProvider } from "@/lib/i18n";
import { createProjectIdFromPath } from "@/lib/projectId";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";

import { ARCHIVE_VIEW_HOME, ARCHIVE_VIEW_PROJECT, archiveScenarios, archiveSearchExample, archiveViewSessions, archiveViewStates } from "../../../src/ui/archive-view.states";
import type { ArchiveScenario } from "../../../src/ui/archive-view.states";
import { PortalsInFixture } from "./portals";
import { Tag, Tagger } from "./tag";

const PROJECT = { id: createProjectIdFromPath(ARCHIVE_VIEW_PROJECT.path), path: ARCHIVE_VIEW_PROJECT.path, label: ARCHIVE_VIEW_PROJECT.label };
const ignore = () => undefined;
const searchIndex = { backfill: { state: "done", total: 0, done: 0 }, sessions: 1, messages: 2, lifecycleComplete: true };
const markNeedle = (text: string) => text.replace("needle", "\uE000needle\uE001");
function setScenario(scenario: ArchiveScenario) {
  useGlobalSessionsStore.setState({
    archivedSessions: scenario === "ready" ? [...archiveViewSessions] : [],
    activeSessions: [],
    status: scenario === "empty" ? "ready" : scenario,
  });
}

function prepare() {
  const original = globalThis.fetch;
  const previousProjects = useProjectsStore.getState().projects;
  const { archivedSessions, activeSessions, status } = useGlobalSessionsStore.getState();
  const { messageSearchEnabled } = useUIStore.getState();
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
    const path = url.pathname;
    const example = archiveSearchExample;
    const matches = url.searchParams.get("q") === example.query;
    const session = archiveViewSessions.find(({ id }) => id === example.sessionId);
    if (path === "/api/openchamber/message-search/sessions") {
      const hits = matches && session && (url.searchParams.get("role") ?? "user") === "user" ? [{
        sessionId: session.id,
        sessionTitle: session.title,
        directory: session.directory,
        archived: true,
        messageId: example.messageId,
        role: "user",
        createdAt: 1,
        snippet: markNeedle(example.excerpt),
        matchCount: 2,
      }] : [];
      return Response.json({
        status: "ok", hits, next: null, index: searchIndex,
        totals: { sessions: hits.length, byDirectory: { [PROJECT.path]: hits.length } },
      });
    }
    if (path === "/api/openchamber/message-search") {
      const hits = matches && session && url.searchParams.get("session") === session.id ? [{
        id: example.nextMessageId, sessionId: session.id, sessionTitle: session.title, directory: session.directory,
        role: "user", createdAt: 2, snippet: markNeedle(example.followUp),
      }] : [];
      return Response.json({ status: "ok", hits, next: null, index: searchIndex });
    }
    if (path === "/api/config/settings") return Response.json({ projects: [PROJECT], messageSearchEnabled: true });
    if (path.endsWith("/fs/home")) return Response.json({ home: ARCHIVE_VIEW_HOME });
    if (path.endsWith("/fs/directory-stats")) return Response.json({ results: [] });
    if (path === "/api/openchamber/spaces/archives" || path.endsWith("/archives")) return Response.json({ archives: [] });
    if (path === "/api/config" || path === "/api/project") return Response.json([]);
    if (path.startsWith("/api/")) return Response.json({ data: [], cursor: {} });
    return original(input, init);
  };
  useProjectsStore.setState({ projects: [PROJECT] });
  useUIStore.setState({ messageSearchEnabled: true });
  setScenario("ready");
  return () => {
    globalThis.fetch = original;
    useProjectsStore.setState({ projects: previousProjects });
    useGlobalSessionsStore.setState({ archivedSessions, activeSessions, status });
    useUIStore.setState({ messageSearchEnabled });
  };
}

function tagParts(root: HTMLElement) {
  for (const { id } of archiveViewStates) {
    const page = root.querySelector(`[data-testid="${id}"]`);
    if (!page) continue;
    page.querySelector("[data-archive-toolbar]")?.setAttribute("data-testid", `${id}-toolbar`);
    page.querySelector("[data-archive-count]")?.setAttribute("data-testid", `${id}-count`);
    page.querySelector("[data-archive-search-results]")?.setAttribute("data-testid", `${id}-results`);
    page.querySelector("[data-archive-search-results] p.font-semibold")?.parentElement?.setAttribute("data-testid", `${id}-empty`);
    page.querySelector("[data-archive-toolbar] input")?.setAttribute("data-testid", `${id}-search-input`);
    page.querySelector("[data-archive-toolbar] button[aria-label='Clear search']")?.setAttribute("data-testid", `${id}-search-clear`);
    const bucketKeys = ["__all__", ARCHIVE_VIEW_PROJECT.path];
    const bucketButtons = page.querySelectorAll('.group\\/dir > button, button[aria-pressed]');
    bucketButtons.forEach((button, index) => {
      const key = bucketKeys[index];
      if (key) button.setAttribute("data-testid", `${id}-bucket-${key}`);
    });
    for (const session of archiveViewSessions) {
      const result = page.querySelector(`[data-archive-search-result="${session.id}"]`);
      result?.setAttribute("data-testid", `${id}-result-${session.id}`);
      result?.querySelector("[data-conversation-more-matches]")?.setAttribute("data-testid", `${id}-hit-${session.id}-more-matches`);
      result?.querySelector("[data-archive-other-matches] button")?.setAttribute("data-testid", `${id}-match-${archiveSearchExample.nextMessageId}`);
      const title = page.querySelectorAll("span, button");
      title.forEach((element) => {
        if (element.textContent !== session.title) return;
        const row = element.closest('[role="button"]') ?? element.closest("button")?.parentElement;
        row?.setAttribute("data-testid", `${id}-row-${session.id}`);
      });
    }
  }
}

export function ArchiveSessionsViewFixture() {
  const [prepared, setPrepared] = useState(false);
  useLayoutEffect(() => {
    const cleanup = prepare();
    setPrepared(true);
    return cleanup;
  }, []);
  if (!prepared) return null;
  return (
    <I18nProvider>
      <PortalsInFixture />
      <Tagger apply={tagParts} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        <div style={{ display: "flex", gap: 12 }}>
          {archiveScenarios.map((scenario) => (
            <button key={scenario} type="button" data-testid={`archive-view-scenario-${scenario}`} onClick={() => setScenario(scenario)}>{scenario}</button>
          ))}
        </div>
        {archiveViewStates.map(({ id, layout, width, height, direction }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, height, position: "relative", overflow: "hidden" }}>
            <Tag id={id}>
              <ArchiveSessionsView layout={layout} onLeave={ignore} />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
