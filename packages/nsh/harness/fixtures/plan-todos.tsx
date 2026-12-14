import { host, platform, signal, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { PlanTodos } from "../../src/ui/plan-todos";
import type { PlanTodosProps } from "../../src/ui/plan-todos";
import { planTodosErrorID, planTodosFixtureLocale, planTodosStateColumns } from "../../src/ui/plan-todos.states";
import type { PlanTodosState } from "../../src/ui/plan-todos.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

function Frame({ state }: { state: PlanTodosState }) {
  const { id, width, direction, projectRef, planId, defaultOpen, failSave } = state;
  const todos = signal(state.todos);
  const saveTodos: NonNullable<PlanTodosProps["saveTodos"]> = async (project, next, change) => {
    probe(`${id}:save`)();
    probe(JSON.stringify({ project, next: next.map(({ id: todoId, completed }) => [todoId, completed]), change }))();
    const previous = todos();
    todos.set(next);
    await Promise.resolve();
    if (failSave) todos.set(previous);
    return !failSave;
  };

  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <PlanTodos testID={id} projectRef={projectRef} planId={planId} defaultOpen={defaultOpen} todos={todos()} saveTodos={saveTodos} />
    </View>
  );
}

export function PlanTodosFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(planTodosFixtureLocale);
  return () => locale() === planTodosFixtureLocale ? (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased">
      {planTodosStateColumns.map((column) => (
        <View class="items-start gap-3">
          {column.map((state) => <Frame state={state} />)}
        </View>
      ))}
      <Toaster closeLabel={t("dialog.common.actions.close")} testIDs={{ "toast-1": planTodosErrorID }} />
    </View>
  ) : null;
}
