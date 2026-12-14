import { useLayoutEffect, useState } from "react";

import { SessionGoalDialog } from "@/components/chat/SessionGoalDialog";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import type { Session } from "@/lib/opencode/model";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { getSessionGoal } from "@/lib/sessionGoalMetadata";
import type { SessionGoalPayload } from "@/lib/sessionGoalMetadata";
import { useSmallModelStore } from "@/stores/useSmallModelStore";
import { useUIStore } from "@/stores/useUIStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { goalFixtureDirectory, sessionGoalDialogState } from "../../../src/ui/session-goal-dialog.states";
import type { SessionGoalDialogState } from "../../../src/ui/session-goal-dialog.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement, state: SessionGoalDialogState) {
  const { id } = state;
  const set = (element: Element | null | undefined, part: string) => {
    if (element) element.setAttribute("data-testid", part ? `${id}-${part}` : id);
  };
  const dialog = root.querySelector('[role="dialog"]');
  if (state.props.isMobile) {
    const sheet = dialog?.firstElementChild;
    sheet?.setAttribute("data-testid", "panel-sheet");
    const header = sheet?.firstElementChild;
    header?.setAttribute("data-testid", "panel-header");
    header?.querySelector("h2")?.setAttribute("data-testid", "panel-title");
    header?.querySelector("button")?.setAttribute("data-testid", "panel-close");
  } else {
    set(root.querySelector('[data-slot="dialog-overlay"]'), "backdrop");
    set(dialog?.querySelector('[data-slot="dialog-title"]'), "title");
  }
  set(dialog, "");
  const form = dialog?.querySelector(".space-y-3");
  const status = form?.querySelector(".rounded-lg");
  set(status, "status");
  set(status?.querySelector(".tabular-nums"), "status-usage");
  const field = form?.querySelector("textarea");
  const objective = field?.closest(".group\\/textarea");
  set(form?.querySelector("[aria-label].tabular-nums"), "counter");
  set(objective, "objective");
  set(field, "objective-field");
  set(objective?.querySelector('[role="separator"]'), "objective-resize");
  const budget = form?.querySelector('[role="button"][aria-pressed]');
  set(budget, "budget");
  const checkbox = budget?.querySelector('[role="checkbox"]');
  set(checkbox, "checkbox");
  if (checkbox?.getAttribute("aria-checked") === "true") set(checkbox.firstElementChild, "checkbox-mark");
  const amount = budget?.nextElementSibling;
  set(amount, "amount");
  set(amount?.firstElementChild, "amount-decrease");
  set(amount?.lastElementChild, "amount-increase");
  set(amount?.querySelector("input"), "amount-field");
  set(amount?.querySelector("[aria-live]"), "amount-value");
  set(form?.querySelector(":scope > p.typography-meta"), "unavailable");
  if (state.props.goal?.status === "complete") {
    const completed = form?.querySelector("p.whitespace-pre-wrap");
    set(completed?.closest(".overlay-scrollbar-wrapper"), "completed");
  }
  const actions = form?.lastElementChild;
  set(actions?.querySelector(":scope > button"), "clear");
  const trailing = actions?.lastElementChild;
  set(trailing?.querySelector("button:first-child"), "cancel");
  set(trailing?.querySelector("button:nth-child(2)"), "save");
  if (state.action === "error") root.querySelector("[data-sonner-toast]")?.setAttribute("data-testid", `${id}-toast`);
}

function seedSession(state: SessionGoalDialogState): Session {
  return {
    id: state.id,
    projectID: "goal-project",
    directory: goalFixtureDirectory,
    title: "Goal fixture",
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
    metadata: state.props.goal ? { openchamber: { goal: { ...state.props.goal } } } : {},
  };
}

function fixtureFetch(state: SessionGoalDialogState, session: Session, original: typeof fetch, file: Promise<Response>): typeof fetch {
  return async (input, init) => {
    const path = new URL(input instanceof Request ? input.url : String(input), location.href).pathname;
    const method = init?.method ?? (input instanceof Request ? input.method : "GET");
    if (path === `/api/goals/objective/${state.id}`) {
      if (method === "GET") {
        return state.props.objectiveContent == null ? file.then((response) => response.clone()) : Response.json({ content: state.props.objectiveContent });
      }
      return Response.json({ goalId: state.props.goal?.id });
    }
    if (path.endsWith(`/session/${state.id}`) && method === "GET") {
      return Response.json({ ...session, location: { directory: session.directory } });
    }
    if (path.endsWith(`/session/${state.id}/interrupt`)) return Response.json({ interrupted: true });
    if (path.startsWith(`/api/openchamber/sessions/${state.id}/metadata`)) {
      if (state.action === "pending") return new Promise<Response>(() => undefined);
      if (state.action === "error") return new Response(null, { status: 500 });
      const request = input instanceof Request ? input : new Request(new URL(path, location.href), init);
      const { patch }: { patch: { openchamber?: { goal?: Partial<SessionGoalPayload> | null } } } = await request.json();
      const goalPatch = patch.openchamber?.goal;
      const metadata = goalPatch
        ? { openchamber: { goal: { ...state.props.goal, ...goalPatch } } }
        : {};
      return Response.json({ metadata, conflict: false });
    }
    return original(input, init);
  };
}

function GoalFrame({ state }: { state: SessionGoalDialogState }) {
  const { t, locale } = useI18n();
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(state.props.open);
  const [sync] = useState(() => {
    const childStores = new ChildStoreManager();
    const runtimeKey = getRuntimeKey();
    const session = seedSession(state);
    let completeFile: () => void = () => undefined;
    const file = new Promise<Response>((resolve) => {
      completeFile = () => resolve(Response.json({ content: "The objective has arrived." }));
    });
    childStores.ensureChild(goalFixtureDirectory, { bootstrap: false }).setState({ session: [session] });
    return {
      session,
      file,
      completeFile,
      childStores,
      runtimeKey,
      sdk: opencodeClient.getSdkClient(),
      currentDirectory: { get: () => goalFixtureDirectory, subscribe: () => () => undefined },
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
    };
  });
  useLayoutEffect(() => {
    const originalFetch = window.fetch;
    window.fetch = fixtureFetch(state, sync.session, originalFetch.bind(window), sync.file);
    const updateSession = (next: (goal: SessionGoalPayload) => SessionGoalPayload) => {
      const store = sync.childStores.getChild(goalFixtureDirectory);
      const record = store?.getState().session[0];
      const goal = record && getSessionGoal(record);
      if (goal && record) store?.setState({
        session: [{ ...record, metadata: { openchamber: { goal: next(goal) } } }],
      });
    };
    const handleKey = (event: KeyboardEvent) => {
      if (!event.altKey || !event.shiftKey) return;
      if (event.code === "KeyU") updateSession((goal) => ({ ...goal, tokensUsed: goal.tokensUsed + 100, turnsUsed: goal.turnsUsed + 1 }));
      if (event.code === "KeyR") updateSession((goal) => ({ ...goal, id: "goal-2", objective: "Their goal", tokensUsed: 0, turnsUsed: 0 }));
      if (event.code === "KeyF") sync.completeFile();
    };
    window.addEventListener("keydown", handleKey, true);
    const { isMobile, sessionGoalChecker } = useUIStore.getState();
    const { byKey } = useSmallModelStore.getState();
    const surface = window.__OPENCHAMBER_SURFACE__;
    window.__OPENCHAMBER_SURFACE__ = state.props.isMobile ? "mobile" : "desktop";
    useUIStore.setState({ isMobile: state.props.isMobile ?? false, sessionGoalChecker: "small-model" });
    useSmallModelStore.setState({
      byKey: {
        [`${sync.runtimeKey}::${goalFixtureDirectory}`]: {
          availability: state.props.goalCheckAvailable === false ? "unavailable" : "available",
          fetchedAt: Date.now(),
        },
      },
    });
    void useI18nStore.getState().setLocale(state.locale);
    setReady(true);
    return () => {
      useUIStore.setState({ isMobile, sessionGoalChecker });
      useSmallModelStore.setState({ byKey });
      window.__OPENCHAMBER_SURFACE__ = surface;
      window.fetch = originalFetch;
      window.removeEventListener("keydown", handleKey, true);
      sync.messageLoader.dispose();
    };
  }, [state, sync]);
  return (
    <div ref={setFrame} dir={state.direction} style={{ position: "relative", width: "100vw", height: "100vh" }}>
      <div id="mobile-overlay-root" />
      {frame && ready && locale === state.locale ? (
        <SyncRuntimeContext.Provider value={sync}>
          <OverlayContainerContext.Provider value={frame}>
            <Tagger apply={(root) => tag(root, state)} />
            {!open && (
              <button
                type="button"
                data-testid={`${state.id}-open`}
                aria-label={t("chat.goal.button.manageAria")}
                style={{ position: "absolute", insetBlockStart: 16, insetInlineStart: 16, width: 160, height: 32 }}
                onClick={() => setOpen(true)}
              />
            )}
            <SessionGoalDialog open={open} onOpenChange={setOpen} sessionId={state.id} directory={goalFixtureDirectory} />
            {state.action === "error" && <Toaster />}
          </OverlayContainerContext.Provider>
        </SyncRuntimeContext.Provider>
      ) : null}
    </div>
  );
}

export function SessionGoalDialogFixture() {
  const params = new URLSearchParams(location.search);
  const state = sessionGoalDialogState(params.get("state") ?? params.get("unit") ?? "");
  return <I18nProvider><GoalFrame state={state} /></I18nProvider>;
}
