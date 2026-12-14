import * as React from "react";

import { PlanTodos } from "@/components/session/project-context/PlanTodos";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/uk";
import { resolveProjectContextId } from "@/lib/projectContextApi";
import { EMPTY_PROJECT_CONTEXT_ENTRY, useProjectContextStore } from "@/stores/useProjectContextStore";

import { planTodosErrorID, planTodosFixtureLocale, planTodosStateColumns, planTodosStates } from "../../../src/ui/plan-todos.states";
import type { PlanTodosState } from "../../../src/ui/plan-todos.states";
import { Tagger } from "./tag";

const projectIDs = new Map(planTodosStates.map((state) => [state.id, resolveProjectContextId(state.projectRef)]));
const failingProject = planTodosStates.find((state) => state.failSave)?.projectRef;

function seedStore() {
  const entries = Object.fromEntries(planTodosStates.flatMap((state) => state.todos === undefined ? [] : [[
    resolveProjectContextId(state.projectRef),
    {
      ...EMPTY_PROJECT_CONTEXT_ENTRY,
      todos: state.todos,
      loaded: !state.loading && !state.error,
      loading: state.loading ?? false,
      error: state.error ?? null,
    },
  ]]));
  useProjectContextStore.setState({
    entries,
    saveTodos: async (project, todos) => {
      const id = resolveProjectContextId(project);
      const previous = useProjectContextStore.getState().entries[id];
      const update = (entry: typeof previous) => {
        useProjectContextStore.setState((store) => ({ entries: { ...store.entries, [id]: entry } }));
      };
      update({ ...previous, todos, error: null });
      await Promise.resolve();
      if (failingProject?.path !== project.path) return true;
      update({ ...previous, error: "Save failed" });
      return false;
    },
  });
}

function tag(root: HTMLElement) {
  const entries = useProjectContextStore.getState().entries;
  for (const { id, planId } of planTodosStates) {
    const section = root.querySelector(`[data-testid="${id}-frame"] > section`);
    if (!section) continue;
    const [trigger, list] = Array.from(section.children);
    section.setAttribute("data-testid", id);
    trigger?.setAttribute("data-testid", `${id}-trigger`);
    trigger?.querySelector("span:first-of-type")?.setAttribute("data-testid", `${id}-title`);
    trigger?.querySelector("span:last-of-type")?.setAttribute("data-testid", `${id}-progress`);
    list?.setAttribute("data-testid", `${id}-list`);
    const linked = entries[projectIDs.get(id) ?? ""]?.todos.filter((todo) => todo.planId === planId) ?? [];
    Array.from(list?.children ?? []).forEach((row, index) => {
      const todo = linked[index];
      if (!todo) return;
      const rowID = `${id}-row-${todo.id}`;
      row.setAttribute("data-testid", rowID);
      row.children[1]?.setAttribute("data-testid", `${rowID}-text`);
      row.children[2]?.setAttribute("data-testid", `${rowID}-lock`);
      const check = row.querySelector('[role="checkbox"]');
      check?.setAttribute("data-testid", `${rowID}-check`);
      const mark = check?.querySelector("svg")?.parentElement;
      if (todo.completed) mark?.setAttribute("data-testid", `${rowID}-check-mark`);
      else mark?.removeAttribute("data-testid");
    });
  }
  const toast = root.querySelector("[data-sonner-toast]");
  toast?.setAttribute("data-testid", planTodosErrorID);
  toast?.querySelector("[data-title]")?.setAttribute("data-testid", `${planTodosErrorID}-title`);
  toast?.querySelector("[data-icon]")?.setAttribute("data-testid", `${planTodosErrorID}-icon`);
  toast?.querySelector("[data-button]")?.setAttribute("data-testid", `${planTodosErrorID}-action`);
  toast?.querySelector("[data-close-button]")?.setAttribute("data-testid", `${planTodosErrorID}-close`);
}

function Frame({ state }: { state: PlanTodosState }) {
  const frame = React.useRef<HTMLDivElement>(null);
  const { id, width, direction, projectRef, planId, defaultOpen } = state;
  React.useLayoutEffect(() => {
    if (defaultOpen === false) frame.current?.querySelector<HTMLButtonElement>('button[aria-expanded="true"]')?.click();
  }, [defaultOpen]);
  return (
    <div ref={frame} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
      <PlanTodos projectRef={projectRef} planId={planId} />
    </div>
  );
}

export function PlanTodosFixture() {
  const [ready, setReady] = React.useState(false);
  React.useLayoutEffect(() => {
    seedStore();
    useI18nStore.setState({ locale: planTodosFixtureLocale, dictionary: dict });
    setReady(true);
  }, []);
  if (!ready) return null;
  return (
    <I18nProvider>
      <div className="flex items-start gap-3 bg-background p-4 text-foreground">
        {planTodosStateColumns.map((column) => (
          <div key={column[0].id} className="flex flex-col items-start gap-3">
            {column.map((state) => <Frame key={state.id} state={state} />)}
          </div>
        ))}
        <Toaster />
        <Tagger apply={tag} />
      </div>
    </I18nProvider>
  );
}
