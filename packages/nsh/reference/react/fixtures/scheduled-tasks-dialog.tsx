import "./evening-clock";

import { useLayoutEffect, useState } from "react";

import { ScheduledTasksView } from "@/components/session/ScheduledTasksDialog";
import { Toaster } from "@/components/ui/sonner";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { formatMessage, useI18nStore } from "@/lib/i18n";
import type { I18nKey } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { getVSCodeBootstrapConfig } from "@/lib/vscodeBootstrap";
import { useProjectsStore } from "@/stores/useProjectsStore";
import type { ScheduledTask } from "@/lib/scheduledTasksApi";

import {
  scheduledTaskFixtureTasks,
  scheduledTaskLoadError,
  scheduledTaskProjects,
  scheduledTasksDialogStates,
  scheduledTasksTranslatedState,
} from "../../../src/ui/scheduled-tasks-dialog.states";
import { LogoProviders } from "./openchamber-logo";

type State = { id: string; project: string; layout: "mobile" | "page"; width: number; height: number; direction: "ltr" | "rtl" };
const chatsProject = "openchamber:chats";

function installScheduler() {
  const originalFetch = window.fetch;
  const originalConfirm = window.confirm;
  const tasks = new Map(scheduledTaskProjects.map(({ id }) => [id, scheduledTaskFixtureTasks(id)]));
  window.confirm = () => true;
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    const match = /^\/api\/projects\/([^/]+)\/scheduled-tasks(?:\/([^/]+))?(?:\/([^/]+))?$/.exec(url.pathname);
    if (!match) return url.pathname.startsWith("/api/") ? new Promise(() => {}) : originalFetch(input, init);
    const project = decodeURIComponent(match[1]);
    const taskId = match[2] ? decodeURIComponent(match[2]) : undefined;
    const method = init?.method ?? "GET";
    const list = tasks.get(project) ?? [];
    if (project === "loading" || match[3] === "run") return new Promise(() => {});
    if (project === "error") return Response.json({ error: scheduledTaskLoadError }, { status: 503 });
    if (method === "DELETE") tasks.set(project, list.filter(({ id }) => id !== taskId));
    if (method === "PUT") {
      const { task }: { task: Partial<ScheduledTask> } = await new Response(init?.body).json();
      tasks.set(project, list.map((item) => item.id === task.id ? { ...item, ...task } : item));
    }
    if (method === "PATCH") {
      const { enabled }: { enabled: boolean } = await new Response(init?.body).json();
      tasks.set(project, list.map((item) => item.id === taskId ? { ...item, enabled, loopApproval: undefined } : item));
    }
    return Response.json({ tasks: tasks.get(project) ?? [] });
  };
  return () => {
    window.fetch = originalFetch;
    window.confirm = originalConfirm;
  };
}

const mark = (node: Element | null | undefined, id: string) => node?.setAttribute("data-testid", id);
const text = (node: Element) => node.textContent?.trim();

function tagView(frame: HTMLElement, id: string) {
  const root = frame.firstElementChild;
  if (!root) return;
  const message = (key: I18nKey) => formatMessage(useI18nStore.getState().dictionary, key);
  mark(root, id);
  const title = message("sessions.scheduledTasks.dialog.actions.newTask");
  mark([...root.querySelectorAll("button")].find((button) => text(button) === title), `${id}-new`);
  mark(root.querySelector('[role="combobox"]'), `${id}-project`);
  for (const [scope, label] of [
    [chatsProject, message("sessions.scheduledTasks.dialog.project.chats")],
    ...scheduledTaskProjects.map((project) => [project.id, project.label]),
  ]) {
    mark([...root.querySelectorAll("button:not([data-slot])")].find((button) => text(button) === label), `${id}-scope-${scope}`);
    mark([...frame.querySelectorAll('[role="option"]')].find((option) => text(option) === label), `${id}-project-item-${scope}`);
  }
  const list = root.querySelector(".min-h-\\[280px\\]");
  mark(list, `${id}-list`);
  mark(list?.querySelector(":scope > .border-dashed"), `${id}-empty`);
  mark(list?.querySelector(":scope > .items-center"), `${id}-loading`);
  for (const task of [...scheduledTaskFixtureTasks("base"), ...scheduledTaskFixtureTasks("statuses")]) {
    const name = [...(list?.querySelectorAll(".typography-ui-header") ?? [])].find((node) => text(node) === task.name);
    const card = name?.parentElement?.parentElement;
    const cardId = `${id}-task-${task.id}`;
    mark(card, cardId);
    mark(name, `${cardId}-name`);
    mark(card?.querySelector('button[role="checkbox"]'), `${cardId}-enabled`);
    mark(card?.querySelector("label"), `${cardId}-toggle-label`);
    const actions = card?.lastElementChild?.lastElementChild;
    const buttons = [...(actions?.querySelectorAll("button") ?? [])];
    for (const [suffix, button] of ["delete", "edit", "run", "open"].map((suffix, index) => [suffix, buttons.at(-1 - index)] as const)) {
      mark(button, `${cardId}-${suffix}`);
    }
  }
}

function Frame({ state, noScopes = false }: { state: State; noScopes?: boolean }) {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!frame) return;
    let selected = state.project === "base" || noScopes;
    const tag = () => {
      tagView(frame, state.id);
      if (selected) return;
      const button = frame.querySelector<HTMLButtonElement>(`[data-testid="${state.id}-scope-${state.project}"]`);
      if (!button) return;
      selected = true;
      queueMicrotask(() => button.click());
    };
    tag();
    const observer = new MutationObserver(tag);
    observer.observe(frame, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [frame, state, noScopes]);
  return (
    <div ref={setFrame} dir={state.direction} data-testid={`${state.id}-frame`} style={{ position: "relative", width: state.width, height: state.height }}>
      {frame ? <OverlayContainerContext.Provider value={frame}>
        <ScheduledTasksView layout={state.layout} onLeave={() => {}} />
      </OverlayContainerContext.Provider> : null}
    </div>
  );
}

function Cases({ noScopes = false, translated = false }: { noScopes?: boolean; translated?: boolean }) {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const projects = useProjectsStore.getState();
    const previous = getVSCodeBootstrapConfig();
    const language = useI18nStore.getState();
    if (noScopes) Object.assign(window, { __VSCODE_CONFIG__: {} });
    if (translated) useI18nStore.setState({ locale: "ar", dictionary: arabic });
    useProjectsStore.setState({ projects: noScopes ? [] : scheduledTaskProjects, activeProjectId: noScopes ? null : "base" });
    const restoreScheduler = installScheduler();
    setReady(true);
    return () => {
      if (noScopes) Object.assign(window, { __VSCODE_CONFIG__: previous ?? undefined });
      if (translated) useI18nStore.setState(language);
      useProjectsStore.setState(projects);
      restoreScheduler();
    };
  }, [noScopes, translated]);
  return ready ? (
    <LogoProviders>
      <div className="flex flex-col items-start gap-4 bg-background p-4">
        {noScopes ? (
          <Frame state={{ ...scheduledTasksDialogStates[5], id: "scheduled-tasks-dialog-no-scopes", height: 380 }} noScopes />
        ) : (translated ? [scheduledTasksTranslatedState] : scheduledTasksDialogStates).map((state) => <Frame key={state.id} state={state} />)}
      </div>
      <Toaster />
    </LogoProviders>
  ) : null;
}

export function ScheduledTasksDialogFixture() {
  return <Cases />;
}

export function ScheduledTasksDialogNoScopesFixture() {
  return <Cases noScopes />;
}

export function ScheduledTasksDialogTranslatedFixture() {
  return <Cases translated />;
}
