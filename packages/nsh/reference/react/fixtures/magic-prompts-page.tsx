import * as React from "react";
import { z } from "zod";

import { MagicPromptsPage } from "@/components/sections/magic-prompts/MagicPromptsPage";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";
import { selectSettingsTarget } from "@/lib/settings/machine-target";
import { useMagicPromptsStore } from "@/stores/useMagicPromptsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { CHAT_PROJECT, GLOBAL_INSTRUCTIONS, GLOBAL_VISIBLE, INSTRUCTIONS, MAGIC_UNIT, PROJECT, PROJECT_VISIBLE, VISIBLE, WORKTREE, magicPromptState } from "../../../src/ui/magic-prompts-page.states";
import { Tagger } from "./tag";

const state = magicPromptState(new URLSearchParams(location.search).get("unit"));
const ids = state.group === "walkthrough" ? ["walkthrough.instructions"] : state.group === "session.fusion" ? ["session.fusion.visible", "session.fusion.instructions", "session.fusion.codeInstructions"] : [VISIBLE, INSTRUCTIONS];
const saveSchema = z.object({ text: z.string() });

function installFixture(holdRead: (release: () => void) => void, holdWrite: (release: () => void) => void) {
  const global = new Map<string, string>(state.overrides ? [[VISIBLE, GLOBAL_VISIBLE], [INSTRUCTIONS, GLOBAL_INSTRUCTIONS]] : []);
  const projects = new Map([[PROJECT.id, new Map<string, string>(state.projectOverrides ? [[VISIBLE, PROJECT_VISIBLE]] : [])], [WORKTREE.id, new Map<string, string>()]]);
  let globalReads = 0;
  let projectReads = 0;
  const record = () => ({ version: 1, overrides: Object.fromEntries(global) });
  const view = (id: string) => ({
    version: 1,
    project: { id, path: id === WORKTREE.id ? WORKTREE.path : PROJECT.path, file: ".openchamber/magic-prompts.json" },
    scopes: {
      global: state.badGlobal ? { status: "invalid", reason: "Unexpected global token" } : { status: "ok", overrides: Object.fromEntries(global) },
      project: state.badProject && projectReads <= 1 ? { status: "invalid", reason: "Unexpected token" } : { status: "ok", overrides: Object.fromEntries(projects.get(id) ?? []) },
    },
  });
  const source = window.fetch;
  const initialProjects = useProjectsStore.getState();
  useProjectsStore.setState({ projects: state.noProject ? [] : [PROJECT, CHAT_PROJECT, WORKTREE], activeProjectId: state.noProject ? null : CHAT_PROJECT.id });
  selectSettingsTarget("library", null, state.noProject ? null : PROJECT.path);
  useMagicPromptsStore.getState().setSelectedPromptId(state.group ?? "git.commit.generate");
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    const prefix = "/api/magic-prompts";
    if (!url.pathname.startsWith(prefix)) return source.call(window, input, init);
    const projectId = url.searchParams.get("projectId");
    const method = init?.method ?? "GET";
    if (method === "GET") {
      if (projectId) { projectReads += 1; return Response.json(view(projectId)); }
      globalReads += 1;
      const captured = record();
      if (state.pendingRead) return new Promise<Response>(() => undefined);
      if (state.holdRefresh && globalReads === 2) await new Promise<void>(holdRead);
      if (state.badGlobal) return Response.json({ error: "Global magic prompts cannot be read" }, { status: 409 });
      return Response.json(captured);
    }
    if (state.failWrite) return Response.json({ error: "Write denied by fixture" }, { status: 403 });
    if (state.holdWrite) await new Promise<void>(holdWrite);
    const values = projectId ? projects.get(projectId) : global;
    if (!values) return Response.json({ error: "Project not found" }, { status: 404 });
    const id = decodeURIComponent(url.pathname.slice(prefix.length + 1));
    if (method === "PUT" && id) {
      const { text } = saveSchema.parse(JSON.parse(String(init?.body ?? "{}")));
      values.set(id, text);
    } else if (id) values.delete(id);
    else values.clear();
    return Response.json(projectId ? view(projectId) : record());
  };
  return () => {
    window.fetch = source;
    useProjectsStore.setState(initialProjects);
    selectSettingsTarget("library", null, null);
  };
}

function Tags() {
  const { t } = useI18n();
  const tagParts = React.useCallback((root: HTMLElement) => {
    const page = root.querySelector(`[data-testid="${MAGIC_UNIT}"]`);
    if (!page) return;
    const tag = (node: Element | null | undefined, part: string) => node?.setAttribute("data-testid", `${MAGIC_UNIT}-${part}`);
    const all = page.querySelectorAll("textarea");
    all.forEach((field, index) => {
      const id = ids[index];
      tag(field, `${id}-field`);
      const section = field.closest("section");
      tag(section?.querySelector("[data-magic-prompt-status]"), `${id}-status`);
      const buttons = [...(section?.querySelectorAll("button") ?? [])];
      tag(buttons.at(-2), `${id}-reset`);
      tag(buttons.at(-1), `${id}-save`);
    });
    const scope = page.querySelector('[data-settings-item="magic-prompts.scope"] [role="group"]');
    tag(scope?.querySelectorAll("button")[0], "scope-global");
    tag(scope?.querySelectorAll("button")[1], "scope-project");
    tag(page.querySelector('[data-settings-item="magic-prompts.reset-overrides"]'), "reset-all");
    tag(page.querySelector('[role="alert"]'), "error");
    tag(page.querySelector('[role="alert"] button'), "retry");
    const loading = [...page.querySelectorAll("[aria-label]")].find((node) => node.getAttribute("aria-label") === t("settings.magicPrompts.page.loading.aria"));
    tag(loading?.parentElement, "loading");
  }, [t]);
  return <Tagger apply={tagParts} />;
}

export function MagicPromptsPageFixture() {
  const [ready, setReady] = React.useState(false);
  const [read, setRead] = React.useState<(() => void) | null>(null);
  const [write, setWrite] = React.useState<(() => void) | null>(null);
  React.useLayoutEffect(() => {
    const dispose = installFixture((release) => setRead(() => release), (release) => setWrite(() => release));
    if (state.locale) void useI18nStore.getState().setLocale(state.locale).then(() => setReady(true));
    else setReady(true);
    return dispose;
  }, []);
  if (!ready) return null;
  return (
    <ThemeSystemProvider>
      <I18nProvider>
        <TooltipProvider>
          <Tags />
          <div className="flex flex-col bg-background" dir={state.locale === "ar" ? "rtl" : "ltr"} style={{ width: state.width ?? 780, height: 760 }}>
            {state.holdRefresh || state.holdWrite ? (
              <div className="flex gap-1">
                <button type="button" data-testid="magic-release-read" disabled={!read} onClick={() => { read?.(); setRead(null); }}>Release read</button>
                <button type="button" data-testid="magic-release-write" disabled={!write} onClick={() => { write?.(); setWrite(null); }}>Release write</button>
                <button type="button" data-testid="magic-change-target" onClick={() => selectSettingsTarget("library", null, WORKTREE.path)}>Select worktree</button>
              </div>
            ) : null}
            <div data-testid={MAGIC_UNIT} className="flex min-h-0 flex-1 flex-col"><MagicPromptsPage /></div>
          </div>
          <Toaster />
        </TooltipProvider>
      </I18nProvider>
    </ThemeSystemProvider>
  );
}
