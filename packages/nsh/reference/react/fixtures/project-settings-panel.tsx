import * as React from "react";

import { ProjectSettingsPanel } from "@/components/sections/projects/ProjectSettingsPanel";
import { TooltipProvider } from "@/components/ui/tooltip";
import { registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import type { RuntimeAPIs } from "@/lib/api/types";
import { I18nProvider } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";

import { environment, PANEL, project, projectSettingsPanelState, setup } from "../../../src/ui/project-settings-panel.states";
import { Tagger } from "./tag";

const state = projectSettingsPanelState(new URLSearchParams(location.search).get("unit"));
const noop = () => undefined;
const tabIds = state.vscode ? ["general", "actions", "worktrees"] : ["general", "actions", "worktrees", "environment"];

function tagParts(root: HTMLElement) {
  const panel = root.querySelector(`[data-testid="${PANEL}"]`);
  if (!panel) return;
  const list = panel.querySelector('[role="tablist"]');
  list?.setAttribute("data-testid", `${PANEL}-tabs-list`);
  list?.querySelectorAll('[role="tab"]').forEach((node, index) => node.setAttribute("data-testid", `${PANEL}-tabs-${tabIds[index]}`));
  panel.querySelector('[data-settings-item="projects.close"]')?.setAttribute("data-testid", `${PANEL}-close`);
  panel.querySelector("input")?.setAttribute("data-testid", `${PANEL}-header-name`);
}

function FixturePanel() {
  const [tab, setTab] = React.useState(state.tab);
  return (
    <div data-testid={PANEL} className="flex min-h-0 flex-col bg-background" dir={state.locale === "ar" ? "rtl" : "ltr"} style={{ width: state.width ?? 760, height: 480 }}>
      <ProjectSettingsPanel project={project} tab={tab} onTabChange={setTab} frame={state.frame} onIdentitySave={noop} onCloseProject={state.close ? noop : undefined} />
    </div>
  );
}

function readFixtureData(mode: "loading" | "failed" | undefined, data: typeof setup | typeof environment) {
  if (mode === "loading") return new Promise<Response>(() => undefined);
  if (mode === "failed") return Promise.resolve(Response.json({ error: "Environment unavailable" }, { status: 500 }));
  return Promise.resolve(Response.json(data));
}

export function ProjectSettingsPanelFixture() {
  const [ready, setReady] = React.useState(false);
  React.useLayoutEffect(() => {
    const runtime = { isVSCode: state.vscode ?? false };
    const git = { checkIsGitRepository: () => Promise.resolve(true) };
    // SAFETY: this fixture supplies the runtime flag and the repository check read by the panel.
    const apis = { runtime, git } as RuntimeAPIs;
    registerRuntimeAPIs(apis);
    const fetch = window.fetch;
    window.fetch = (input, init) => {
      const address = input instanceof Request ? input.url : input;
      const pathname = new URL(address, location.href).pathname;
      if (/^\/api\/projects\/[^/]+\/config$/.test(pathname)) return readFixtureData(state.setup, setup);
      if (pathname.startsWith("/api/environment/projects/")) return readFixtureData(state.environment, environment);
      return fetch.call(window, input, init);
    };
    if (state.locale) void useI18nStore.getState().setLocale(state.locale).then(() => setReady(true));
    else setReady(true);
    return () => {
      window.fetch = fetch;
      registerRuntimeAPIs(null);
    };
  }, []);
  if (!ready) return null;
  return (
    <ThemeSystemProvider>
      <I18nProvider>
        <TooltipProvider>
          <Tagger apply={tagParts} />
          <FixturePanel />
        </TooltipProvider>
      </I18nProvider>
    </ThemeSystemProvider>
  );
}
