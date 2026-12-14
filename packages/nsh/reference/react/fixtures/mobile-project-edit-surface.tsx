import { useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { MobileProjectEditSurface } from "@/apps/MobileProjectEditSurface";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { COLOR_PRESETS } from "@/lib/colorPresets";
import { useI18n } from "@/lib/i18n";
import { PROJECT_ICONS } from "@/lib/projectMeta";
import { useSpacesStore } from "@/lib/spaces/spaces-store";
import { markWorktreeRemoving } from "@/lib/worktrees/worktreeRemovalState";
import { useGitStore } from "@/stores/useGitStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { createWebAPIs } from "../../../../web/src/api";
import { fixtureSpace, mobileProjectEditSurfaceStates, projectFixtureImage } from "../../../src/ui/mobile-project-edit-surface.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const params = new URLSearchParams(location.search);
const state = mobileProjectEditSurfaceStates.find(({ id }) => id === params.get("state")) ?? mobileProjectEditSurfaceStates[0];
const { id, project, worktrees, options } = state;
const spaces = options.spaces === "populated" && project ? [fixtureSpace(project.path)] : [];
const apis = createWebAPIs();
const childStores = new ChildStoreManager();
const runtimeKey = "mobile-project-edit-fixture";
const runtime = {
  childStores, runtimeKey,
  sdk: OpenCode.make({ baseUrl: location.origin, fetch: async () => Response.json({}, { status: 503 }) }),
  messageLoader: new SessionMessageLoader(childStores, {
    sdk: { getSessionMessages: async () => { throw new Error("No sessions in the fixture"); } },
    runtimeKey,
  }),
  currentDirectory: { get: () => project?.path ?? "", subscribe: () => () => undefined },
};

function Frame() {
  const { t } = useI18n();
  const [portal, setPortal] = useState<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(options.open !== false);
  useLayoutEffect(() => {
    const originalFetch = window.fetch;
    window.fetch = (request, init) => {
      const path = new URL(request instanceof Request ? request.url : request.toString(), location.href).pathname;
      if (path.endsWith("/icon")) {
        if (options.image === "missing") return Promise.resolve(Response.json({}, { status: 404 }));
        return Promise.resolve(new Response(projectFixtureImage, { headers: { "Content-Type": "image/svg+xml" } }));
      }
      if (path === "/api/openchamber/spaces") {
        return options.spaces === "loading" ? new Promise(() => undefined) : Promise.resolve(Response.json({ spaces }));
      }
      if (path.startsWith("/api/")) return Promise.resolve(Response.json({}, { status: 503 }));
      return originalFetch(request, init);
    };
    registerRuntimeAPIs(apis);
    useUIStore.setState({ isMobile: true, isolatedSpacesEnabled: Boolean(options.spaces) });
    useSpacesStore.setState({ journey: options.spaces === "loading" ? null : new Map(spaces.map((space) => [space.id, space])) });
    useSessionUIStore.setState({ availableWorktreesByProject: new Map(project ? [[project.path, worktrees]] : []) });
    if (project && options.git !== undefined) {
      const git = useGitStore.getState();
      git.setActiveDirectory(project.path);
      const entry = useGitStore.getState().directories.get(project.path);
      if (entry) useGitStore.setState({ directories: new Map([[project.path, { ...entry, isGitRepo: options.git }]]) });
    }
    if (options.removing && worktrees[0]) markWorktreeRemoving(worktrees[0].path);
    useProjectsStore.setState({
      projects: project ? [project] : [],
      updateProjectMeta: () => undefined,
      discoverProjectIcon: async () => {
        if (options.discovery === "pending") return new Promise(() => undefined);
        if (options.discovery === "failure") return { ok: false, error: "Host unavailable" };
        if (options.discovery === "skip") return { ok: true, skipped: true };
        useProjectsStore.setState({ projects: project ? [{ ...project, iconImage: { mime: "image/svg+xml", source: "auto", updatedAt: 101 } }] : [] });
        return { ok: true };
      },
      removeProjectIcon: async () => {
        useProjectsStore.setState({ projects: project ? [{ ...project, iconImage: null }] : [] });
        return { ok: true };
      },
    });
    setReady(true);
    return () => {
      window.fetch = originalFetch;
      registerRuntimeAPIs(null);
    };
  }, []);
  return (
    <div data-testid={`${id}-frame`} dir={state.direction} style={{ width: state.width, height: state.height, position: "relative", transform: "translateZ(0)", overflow: "hidden" }}>
      <div id="mobile-surface-root" ref={setPortal} />
      <Tagger apply={(root) => {
        const dialog = root.querySelector("section[role=dialog]");
        if (!dialog) return;
        const tag = (node: Element | null | undefined, name: string) => node?.setAttribute("data-testid", `${id}-${name}`);
        const button = (label: string) => dialog.querySelector(`button[aria-label="${CSS.escape(label)}"]`);
        const label = (text: string) => Array.from(dialog.querySelectorAll("label")).find((node) => node.textContent === text);
        tag(dialog.querySelector(".overlay-scrollbar-container"), "scroll");
        tag(dialog.querySelector(".size-16"), "preview");
        tag(dialog.querySelector(".size-16 img"), "image");
        tag(dialog.querySelector("input"), "name");
        tag(button(t("projectEditDialog.actions.save")), "save");
        tag(button(t("mobile.surface.closeAria")), "close");
        tag(label(t("mobile.projectEdit.worktreesTitle"))?.parentElement, "worktrees");
        tag(label(t("mobile.projectEdit.spacesTitle"))?.parentElement, "spaces");
        const none = dialog.querySelectorAll(`button[aria-label="${CSS.escape(t("projectEditDialog.option.none"))}"]`);
        tag(none[0], "color-none");
        tag(none[1], "icon-none");
        COLOR_PRESETS.forEach((color, index) => tag(button(t("settings.projects.appearance.colorSwatchAria", { color })), `color-${index}`));
        PROJECT_ICONS.forEach((icon) => tag(button(icon.label), `icon-${icon.key}`));
        worktrees.forEach((worktree, index) => {
          const deleteAction = button(t("mobile.projectEdit.deleteWorktreeAria", { label: worktree.branch || worktree.label || worktree.path }));
          tag(deleteAction, `worktree-${index}-delete`);
          tag(deleteAction?.parentElement, `worktree-${index}`);
        });
        for (const action of dialog.querySelectorAll("button")) {
          const text = action.textContent?.trim();
          if (text === t("projectEditDialog.actions.discoverFavicon") || text === t("projectEditDialog.actions.discovering")) tag(action, "discover");
          if (text === t("projectEditDialog.actions.removeProjectIcon")) tag(action, "remove-image");
        }
      }} />
      {portal && ready ? (
        <OverlayContainerContext.Provider value={portal}>
          <RuntimeAPIContext.Provider value={apis}>
            <SyncRuntimeContext.Provider value={runtime}>
              <MobileProjectEditSurface open={open} project={project} onClose={() => setOpen(false)} />
            </SyncRuntimeContext.Provider>
          </RuntimeAPIContext.Provider>
        </OverlayContainerContext.Provider>
      ) : null}
    </div>
  );
}

export function MobileProjectEditSurfaceFixture() {
  return <LogoProviders><Frame /></LogoProviders>;
}
