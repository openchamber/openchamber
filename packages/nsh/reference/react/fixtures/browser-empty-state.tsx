import { useLayoutEffect, useState } from "react";
import { Popover } from "@base-ui/react/popover";

import { BrowserEmptyState } from "@/components/browser/BrowserEmptyState";
import { TooltipProvider } from "@/components/ui/tooltip";
import { setAnnouncedDevServers } from "@/lib/browser/announcedServers";
import { useI18nStore } from "@/lib/i18n";
import { getRuntimeKey } from "@/lib/runtime-switch";
import type { SpaceEntry } from "@/lib/spaces/spaces-api";
import { useSpacesStore } from "@/lib/spaces/spaces-store";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { getSafeStorage } from "@/stores/utils/safeStorage";
import { useSessionUIStore } from "@/sync/session-ui-store";

import {
  browserEmptyStateColumns,
  browserEmptyStateLocale,
  browserEmptyStateStates,
  initialHiddenPorts,
  project,
  worktree,
} from "../../../src/ui/browser-empty-state.states";
import type { BrowserEmptyStateState } from "../../../src/ui/browser-empty-state.states";
import { LogoProviders } from "./openchamber-logo";
import { Tag } from "./tag";

const hiddenKey = "oc.browser.hiddenDevServerPorts.v1";
const statesByDirectory = new Map(browserEmptyStateStates.map((state) => [state.directory, state]));

function installData(mobile: boolean) {
  const runtimeWindow: Window & { __OPENCHAMBER_API_BASE_URL__?: string } = window;
  const originalFetch = window.fetch;
  const oldBase = runtimeWindow.__OPENCHAMBER_API_BASE_URL__;
  const oldSurface = window.__OPENCHAMBER_SURFACE__;
  const oldProjects = useProjectsStore.getState().projects;
  const oldWorktrees = useSessionUIStore.getState().availableWorktreesByProject;
  const oldJourney = useSpacesStore.getState().journey;
  const storage = getSafeStorage();
  const oldHidden = storage.getItem(hiddenKey);

  runtimeWindow.__OPENCHAMBER_API_BASE_URL__ = "https://preview-host.example";
  window.__OPENCHAMBER_SURFACE__ = mobile || new URLSearchParams(location.search).get("surface") === "mobile" ? "mobile" : "desktop";
  storage.setItem(hiddenKey, JSON.stringify({ [getRuntimeKey()]: initialHiddenPorts }));
  useProjectsStore.setState({
    projects: [
      { ...project, id: "studio" },
      ...browserEmptyStateStates.flatMap((state) => state.space && !state.space.stopped
        ? [{ id: state.directory, path: state.directory, label: state.space.name }]
        : []),
    ],
  });
  useSessionUIStore.setState({
    availableWorktreesByProject: new Map([[project.path, [{
      ...worktree, projectDirectory: project.path, branch: "landing-page",
    }]]]),
  });
  const journey = new Map<string, SpaceEntry>();
  for (const state of browserEmptyStateStates) {
    const urls = state.servers.filter(({ candidate }) => candidate.announced).map(({ candidate }) => candidate.url);
    if (urls.length > 0) setAnnouncedDevServers(state.directory, urls);
    if (!state.space) continue;
    const id = state.directory.split("/")[2];
    journey.set(id, {
      id, name: state.space.name, placeId: "docker", machine: "Lab machine",
      projectDirectory: null, directory: state.directory, projectFolder: { path: null, found: null },
      state: state.space.stopped ? "exited" : "running", stoppedIdle: false,
      step: null, failure: null, network: null, grants: [], access: null,
      needsAccess: [], accessFailures: [], damage: null, setup: null,
    });
  }
  useSpacesStore.setState({ journey });

  window.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    if (url.pathname !== "/api/dev-servers") return originalFetch(input, init);
    const headers = new Headers(input instanceof Request ? input.headers : init?.headers);
    const path = headers.get("x-opencode-directory");
    const directory = path ? decodeURIComponent(path) : "/fixture/remote";
    const state = statesByDirectory.get(directory);
    const servers = state?.servers.flatMap(({ discovery }) => discovery ? [discovery] : []) ?? [];
    return Promise.resolve(state?.discovery === "unavailable"
      ? new Response(null, { status: 503 })
      : Response.json({ servers }));
  };

  return () => {
    window.fetch = originalFetch;
    runtimeWindow.__OPENCHAMBER_API_BASE_URL__ = oldBase;
    window.__OPENCHAMBER_SURFACE__ = oldSurface;
    if (oldHidden === null) storage.removeItem(hiddenKey);
    else storage.setItem(hiddenKey, oldHidden);
    useProjectsStore.setState({ projects: oldProjects });
    useSessionUIStore.setState({ availableWorktreesByProject: oldWorktrees });
    useSpacesStore.setState({ journey: oldJourney });
    for (const state of browserEmptyStateStates) setAnnouncedDevServers(state.directory, []);
  };
}

function tagControls() {
  const root = document.getElementById("fixture");
  if (!root) return;
  for (const state of browserEmptyStateStates) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    const panel = frame?.querySelector(`[data-testid="${state.id}"]`);
    const header = panel?.children[1];
    header?.children[0]?.setAttribute("data-testid", `${state.id}-title`);
    header?.children[1]?.setAttribute("data-testid", `${state.id}-hint`);
    const status = panel?.children[2];
    if (status?.tagName === "SPAN") {
      status.setAttribute("data-testid", `${state.id}-unavailable`);
    } else if (status) {
      status.children[0]?.setAttribute("data-testid", `${state.id}-servers-title`);
      const notice = status.children[1];
      if (notice?.tagName === "SPAN") notice.setAttribute("data-testid", `${state.id}-remote-only`);
    }

    const taggedGroups = new Set<Element>();
    frame?.querySelectorAll<HTMLButtonElement>("button:not([data-slot])").forEach((button) => {
      const title = button.querySelector('span[dir="auto"]');
      const server = state.servers.find(({ candidate }) => (
        (candidate.page?.title || candidate.command || candidate.address) === title?.textContent
      ));
      if (!server) return;
      const { port } = server.candidate;
      button.dataset.testid = `${state.id}-port-${port}`;
      title?.setAttribute("data-testid", `${button.dataset.testid}-title`);
      button.querySelector('span[dir="ltr"]')?.setAttribute("data-testid", `${button.dataset.testid}-address`);
      const hide = button.parentElement?.querySelector<HTMLButtonElement>("[data-hide-port]");
      if (hide) hide.dataset.testid = `${state.id}-hide-${port}`;
      const group = button.parentElement?.parentElement;
      if (group && !taggedGroups.has(group)) {
        taggedGroups.add(group);
        group.querySelector(':scope > span > span[dir="auto"]')?.setAttribute("data-testid", `${state.id}-folder-${port}`);
      }
    });
    const show = frame?.querySelector<HTMLButtonElement>('button[data-slot="button"]:not([data-hide-port])');
    if (show) show.dataset.testid = `${state.id}-show-hidden`;
  }

  document.querySelectorAll<HTMLElement>('[data-slot="tooltip-content"]').forEach((popup) => {
    const tooltip = popup.closest('[role="tooltip"]') ?? popup;
    const trigger = [...root.querySelectorAll<HTMLElement>("[data-hide-port]")].find((button) => (
      Boolean(tooltip.id) && button.getAttribute("aria-describedby") === tooltip.id
    )) ?? root.querySelector<HTMLElement>("[data-hide-port][data-popup-open]");
    if (!trigger?.dataset.testid) return;
    popup.dataset.testid = `${trigger.dataset.testid}-tooltip`;
  });
}

function BrowserFrame({ state }: { state: BrowserEmptyStateState }) {
  const [opened, setOpened] = useState<string>();
  return (
    <div
      dir={state.direction}
      data-testid={`${state.id}-frame`}
      style={{ position: "relative", flexShrink: 0, width: state.width, height: state.height }}
    >
      {opened ? (
        <div data-testid={state.id} className="absolute inset-0 bg-background">
          <span data-testid={`${state.id}-opened`}>{opened}</span>
        </div>
      ) : (
        <Tag id={state.id}>
          <BrowserEmptyState visible={state.visible} directory={state.directory} onOpen={setOpened} />
        </Tag>
      )}
    </div>
  );
}

function Fixture({ mobile }: { mobile: boolean }) {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const uninstallData = installData(mobile);
    const locale = useI18nStore.getState().locale;
    let active = true;
    void useI18nStore.getState().applyProfileLocale(browserEmptyStateLocale).then(() => {
      if (active) setReady(true);
    });
    const observer = new MutationObserver(tagControls);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-describedby", "data-popup-open"] });
    return () => {
      active = false;
      observer.disconnect();
      uninstallData();
      void useI18nStore.getState().applyProfileLocale(locale);
    };
  }, [mobile]);

  return (
    <LogoProviders>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <Popover.Root>
          <Popover.Portal keepMounted container={document.getElementById("fixture")}>
            <div style={{ display: "flex", width: "max-content", alignItems: "flex-start", gap: 12, padding: 16 }}>
              {ready && (mobile ? browserEmptyStateColumns.slice(1, 2) : browserEmptyStateColumns).map((column) => (
                <div key={column[0].id} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
                  {column.map((state) => <BrowserFrame key={state.id} state={state} />)}
                </div>
              ))}
            </div>
          </Popover.Portal>
        </Popover.Root>
      </TooltipProvider>
    </LogoProviders>
  );
}

export function BrowserEmptyStateFixture() {
  return <Fixture mobile={false} />;
}

export function BrowserEmptyStateMobileFixture() {
  return <Fixture mobile />;
}
