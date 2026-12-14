import * as React from "react";
import { z } from "zod";

import { PlanView } from "@/components/views/PlanView";
import { holdOpenPlan } from "@/components/session/project-context/openPlanViews";
import { ContextPanelHeaderSlotProvider } from "@/components/layout/contextPanelHeaderSlot";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { I18nProvider } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";
import { opencodeClient } from "@/lib/opencode/client";
import { resolveProjectContextId } from "@/lib/projectContextApi";
import { browserVoiceService } from "@/lib/voice/browserVoiceService";
import { useConfigStore } from "@/stores/useConfigStore";
import { useGitStore } from "@/stores/useGitStore";
import { EMPTY_PROJECT_CONTEXT_ENTRY, useProjectContextStore } from "@/stores/useProjectContextStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { SyncProvider } from "@/sync/sync-context";
import { createWebAPIs } from "../../../../web/src/api/index";

import { planTarget, planViewCase, planViewStates } from "../../../src/ui/plan-view.states";
import { PortalsInFixture } from "./portals";

type State = ReturnType<typeof planViewCase>;

function start(state: State) {
  const target = planTarget(state);
  const projectId = resolveProjectContextId(target.projectRef);
  const saved = { raw: state.raw };
  const previous = globalThis.fetch;
  const link = { id: "A", file: "A.md", title: "Plan A", createdAt: 1, pinned: false, progress: state.progress };
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    if (url.pathname === "/api/fs/home") return Response.json({ home: "/fixture" });
    if (url.pathname === "/api/config/settings") return Response.json({});
    if (url.pathname === "/api/magic-prompts") return Response.json({ version: 1, overrides: {} });
    if (url.pathname.endsWith("/event")) return new Response(new ReadableStream(), { headers: { "Content-Type": "text/event-stream" } });
    if (url.pathname.endsWith("/plans/A")) {
      if (state.status === "loading") return new Promise<Response>(() => {});
      if (state.status === "error" || (state.saveFails && init?.method === "PUT")) return Response.json({ error: "Fixture request failed" }, { status: 503 });
      if (init?.method === "PUT") {
        saved.raw = z.object({ raw: z.string() }).parse(JSON.parse(String(init.body))).raw;
        return Response.json({ plan: link, raw: saved.raw });
      }
      return Response.json({ ...link, raw: saved.raw, body: saved.raw, path: null });
    }
    if (url.pathname.startsWith("/api/project-context/")) return Response.json({ notes: [], todos: [], plans: [link], sharedPlansDir: null });
    if (!url.pathname.startsWith("/api/") && url.origin === location.origin) return previous(input, init);
    return Response.json({ error: "Unavailable in fixture" }, { status: 503 });
  }, previous);
  localStorage.setItem("openchamber:plan:md-viewer-mode", JSON.stringify(state.mode ?? "preview"));
  useProjectContextStore.setState({ entries: { [projectId]: { ...EMPTY_PROJECT_CONTEXT_ENTRY, loaded: true, plans: [link] } } });
  useProjectsStore.setState({ projects: [{ id: "other", path: "/other" }, target.projectRef], activeProjectId: "other" });
  useUIStore.setState({ isMobile: state.mobile ?? false });
  useConfigStore.setState({ showMessageTTSButtons: Boolean(state.tts) });
  if (state.git) {
    useGitStore.setState((value) => {
      const directories = new Map(value.directories);
      // SAFETY: PlanView reads only isGitRepo on the saved plan's project, and the fixture does not run Git.
      const directory = { isGitRepo: true } as NonNullable<ReturnType<typeof directories.get>>;
      directories.set(target.projectRef.path, directory);
      return { directories };
    });
  }
  if (state.rtl) useI18nStore.getState().setLocale("ar");
  const hold = state.held ? holdOpenPlan(projectId, target.planId) : null;
  const previousSpeak = browserVoiceService.speakText;
  if (state.tts) browserVoiceService.speakText = async () => new Promise(() => {});
  return {
    apis: createWebAPIs(),
    saved,
    target,
    dispose: () => {
      globalThis.fetch = previous;
      browserVoiceService.speakText = previousSpeak;
      void hold?.then(({ release }) => release());
    },
  };
}

function usePlanTestIDs(state: State) {
  const { id } = state;
  React.useLayoutEffect(() => {
    let speakingStage = 0;
    const tag = () => {
      const plan = document.getElementById(`case-${id}`)?.firstElementChild;
      if (!plan) return;
      const header = document.querySelector("[data-context-panel-toolbar]")?.firstElementChild ?? plan.firstElementChild;
      plan.setAttribute("data-testid", id);
      header?.setAttribute("data-testid", `${id}-header`);
      header?.querySelector("span[dir=auto]")?.setAttribute("data-testid", `${id}-title`);
      plan.querySelector(".typography-markdown-body")?.setAttribute("data-testid", `${id}-preview`);
      plan.querySelector(".cm-content")?.setAttribute("data-testid", `${id}-editor`);
      header?.querySelector('button[aria-label="Preview"]')?.setAttribute("data-testid", `${id}-mode`);
      const more = header?.querySelector<HTMLButtonElement>('button[aria-label="More actions"]');
      more?.setAttribute("data-testid", "toolbar-more");
      [...header?.querySelectorAll("button") ?? []].find((button) => button.textContent?.trim() === "Implement")
        ?.setAttribute("data-testid", `${id}-implement`);
      for (const item of document.querySelectorAll<HTMLElement>('[role="menuitem"]')) {
        const action = item.closest('[data-slot="dropdown-menu-sub-content"]') ? "improve" : "implement";
        const keys = new Map([
          ["Improve", "improve"],
          ["Run on several models", "parallel"],
          ["Send to new session", `${action}-session`],
          ["Send to new worktree session", `${action}-worktree`],
          ["Read aloud", "read-aloud"],
          ["Stop speaking", "stop-speaking"],
        ]);
        const key = keys.get(item.textContent?.trim() ?? "");
        if (key) item.setAttribute("data-testid", `${id}-${key}`);
        if (state.tts === "playing" && speakingStage === 1 && key === "read-aloud") {
          speakingStage = 2;
          item.click();
        }
      }
      if (state.tts === "playing" && speakingStage === 0 && more) {
        speakingStage = 1;
        more.click();
      }
    };
    tag();
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [id, state.tts]);
}

function Fixture({ state }: { state: State }) {
  const [environment] = React.useState(() => start(state));
  const [headerSlot, setHeaderSlot] = React.useState<HTMLDivElement | null>(null);
  const multi = new URLSearchParams(location.search).get("interactive") === "true";
  const edits = React.useRef(0);
  usePlanTestIDs(state);
  React.useEffect(() => environment.dispose, [environment]);
  return (
    <I18nProvider>
      <ThemeSystemProvider>
        <RuntimeAPIContext.Provider value={environment.apis}>
          <SyncProvider sdk={opencodeClient.getSdkClient()} directory="/plan-fixture">
            {state.mobile ? <div ref={setHeaderSlot} /> : null}
            <ContextPanelHeaderSlotProvider value={headerSlot}>
              <div id={`case-${state.id}`} dir={state.rtl ? "rtl" : "ltr"} style={{ width: state.width ?? 460, height: 426 }}>
                <PlanView savedProjectPlan={state.status === "none" ? null : environment.target} />
                {multi ? <button type="button" data-testid="agent-edit" onClick={() => {
                  const updates = ["Agent edit", "- [x] Agent edit", "Agent edit", "Second agent edit"];
                  const next = updates[edits.current++];
                  if (!next) return;
                  environment.saved.raw = `# Plan A\n\n${next}`;
                  window.dispatchEvent(new Event("focus"));
                }}>Agent edit</button> : null}
              </div>
            </ContextPanelHeaderSlotProvider>
            <PortalsInFixture />
          </SyncProvider>
        </RuntimeAPIContext.Provider>
      </ThemeSystemProvider>
    </I18nProvider>
  );
}

export function PlanViewFixture() {
  return <Fixture state={planViewCase(new URLSearchParams(location.search).get("case") ?? "")} />;
}

export const planViewVariants = planViewStates.slice(1).map((state) => (
  [`plan-view-${state.id}`, () => <Fixture state={state} />] as const
));
