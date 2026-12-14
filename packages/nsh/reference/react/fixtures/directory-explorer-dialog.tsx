import { useLayoutEffect, useState } from "react";

import { DirectoryExplorerDialog } from "@/components/session/DirectoryExplorerDialog";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { RuntimeAPIProvider } from "@/contexts/RuntimeAPIProvider";
import type { RuntimeAPIs } from "@/lib/api/types";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { createWebAPIs } from "../../../../web/src/api";
import {
  DIRECTORY_EXPLORER_HOME,
  DIRECTORY_EXPLORER_PROJECTS,
  directoryExplorerDialogState,
  directoryExplorerReads,
  explorerCandidate,
} from "../../../src/ui/directory-explorer-dialog.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const state = directoryExplorerDialogState(new URLSearchParams(location.search).get("state") ?? "");
const web = createWebAPIs();
const apis: RuntimeAPIs = { ...web, runtime: { ...web.runtime, platform: state.surface === "vscode" ? "vscode" : "web", isVSCode: state.surface === "vscode" } };

function Explorer() {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(state.open);
  const { t } = useI18n();
  useLayoutEffect(() => {
    const client = {
      listLocalDirectory: opencodeClient.listLocalDirectory, getDirectoryRealPaths: opencodeClient.getDirectoryRealPaths,
      getFilesystemHome: opencodeClient.getFilesystemHome, getFilesystemHomeInfo: opencodeClient.getFilesystemHomeInfo,
      createDirectory: opencodeClient.createDirectory, listProjects: opencodeClient.listProjects, getDirectoryAvailability: opencodeClient.getDirectoryAvailability,
    };
    const projects = useProjectsStore.getState();
    const directory = useDirectoryStore.getState();
    const surfaceKey = "__OPENCHAMBER_SURFACE__";
    const priorSurface = Object.getOwnPropertyDescriptor(window, surfaceKey);
    const fetch = globalThis.fetch;
    Object.defineProperty(window, surfaceKey, { configurable: true, value: state.surface === "mobile" ? "mobile" : "desktop" });
    const reads = directoryExplorerReads(state);
    const home = DIRECTORY_EXPLORER_HOME;
    opencodeClient.listLocalDirectory = reads.list;
    opencodeClient.getDirectoryRealPaths = reads.realPaths;
    opencodeClient.getFilesystemHome = async () => home;
    opencodeClient.getFilesystemHomeInfo = async () => ({ home, chatsRoot: `${home}/chats` });
    opencodeClient.createDirectory = async (path) => ({ success: true, path });
    opencodeClient.getDirectoryAvailability = async () => "available";
    opencodeClient.listProjects = async () => state.listing === "opencode" ? [{ id: "imported", worktree: explorerCandidate.path, name: explorerCandidate.name, vcs: "git", time: { created: 1, updated: 2 }, sandboxes: [] }] : [];
    globalThis.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.origin);
      if (url.pathname === "/api/fs/home") return Promise.resolve(Response.json({ home, chatsRoot: `${home}/chats` }));
      if (url.pathname === "/api/config/settings") return Promise.resolve(Response.json({ projects: DIRECTORY_EXPLORER_PROJECTS }));
      if (url.pathname.startsWith("/api/")) return Promise.resolve(Response.json({}));
      return fetch(input, init);
    };
    useProjectsStore.setState({ projects: DIRECTORY_EXPLORER_PROJECTS, hasServerSnapshot: true });
    useDirectoryStore.setState({ homeDirectory: home });
    window.dispatchEvent(new Event("resize"));
    if (state.direction === "rtl") void useI18nStore.getState().setLocale("ar").then(() => setReady(true));
    else setReady(true);
    return () => {
      Object.assign(opencodeClient, client);
      globalThis.fetch = fetch;
      useProjectsStore.setState(projects); useDirectoryStore.setState(directory);
      if (priorSurface) Object.defineProperty(window, surfaceKey, priorSurface);
      else Reflect.deleteProperty(window, surfaceKey);
    };
  }, []);
  const id = state.id;
  function tag(root: HTMLElement) {
    const dialog = root.querySelector('[role="dialog"]');
    if (!dialog) return;
    dialog.setAttribute("data-testid", id);
    dialog.querySelector("aside")?.setAttribute("data-testid", `${id}-places`);
    const labels = new Map([
      [t("directoryExplorerDialog.browse.home"), "~/"], ["projects", "~/projects/"],
      [t("directoryExplorerDialog.actions.cloneRepository"), "clone"], [t("directoryExplorerDialog.opencode.title"), "opencode"],
    ]);
    for (const button of dialog.querySelectorAll("button[aria-pressed]")) {
      const key = labels.get(button.textContent?.trim() ?? "");
      if (key) button.setAttribute("data-testid", `${id}-place-${key}`);
    }
    const field = dialog.querySelector(`[placeholder="${CSS.escape(t("directoryExplorerDialog.pathInput.placeholder"))}"]`);
    field?.setAttribute("data-testid", `${id}-path`);
    field?.parentElement?.parentElement?.setAttribute("data-testid", `${id}-fields`);
    dialog.querySelector(`[placeholder="${CSS.escape(t("directoryExplorerDialog.clone.remoteUrlPlaceholder"))}"]`)?.setAttribute("data-testid", `${id}-clone-url`);
    const list = dialog.querySelector(".overlay-scrollbar-wrapper");
    list?.setAttribute("data-testid", `${id}-list`);
    list?.querySelectorAll('.overlay-scrollbar-container [role="button"]').forEach((row, index) => row.setAttribute("data-testid", `${id}-row-${index}`));
    const main = dialog.querySelector("aside + div");
    main?.lastElementChild?.setAttribute("data-testid", `${id}-footer`);
    const footer = main?.lastElementChild;
    const submit = footer ? [...footer.querySelectorAll("button")].at(-1) : null;
    submit?.setAttribute("data-testid", `${id}-submit`);
    const controls = new Map([
      [t("directoryExplorerDialog.toggle.showHidden"), "show-hidden"], [t("directoryExplorerDialog.browse.parentDirectory"), "parent"],
      [t("directoryExplorerDialog.browse.retry"), "retry"],
    ]);
    for (const button of dialog.querySelectorAll("button")) {
      const key = controls.get(button.getAttribute("aria-label") ?? button.textContent?.trim() ?? "");
      if (key) button.setAttribute("data-testid", `${id}-${key}`);
    }
  }
  return <div ref={setFrame} dir={state.direction} data-testid={`${id}-frame`} style={{ width: state.width, height: state.height, transform: "translateZ(0)", overflow: "hidden" }}>
    {state.surface === "mobile" ? <div id="mobile-overlay-root" /> : null}
    {frame && ready ? <OverlayContainerContext.Provider value={frame}>
      <DirectoryExplorerDialog open={open} onOpenChange={setOpen} onProjectAdded={state.single ? () => undefined : undefined} />
    </OverlayContainerContext.Provider> : null}
    <Tagger apply={tag} />
    <PortalsInFixture />
  </div>;
}

export function DirectoryExplorerDialogFixture() {
  return <I18nProvider><RuntimeAPIProvider apis={apis}><Explorer /></RuntimeAPIProvider></I18nProvider>;
}
