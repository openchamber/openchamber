import { host, signal, View } from "nsh";
import { useUIStore } from "@/stores/useUIStore";

import { showLocale } from "../../src/lib/i18n";
import { TodosSection } from "../../src/ui/todos-section";
import { todosSectionStates, type TodosSectionState } from "../../src/ui/todos-section.states";
import { probe } from "../probe";

function Frame({ state }: { state: TodosSectionState }) {
  const { id, width, direction, props } = state;
  const todos = signal(props.todos);
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <TodosSection
        {...props}
        todos={todos()}
        testID={id}
        onOpenPlan={(plan) => probe(`${id}:plan:${plan}`)()}
        onSendToCurrentSession={(text) => probe(`${id}:current:${text}`)()}
        onSendToNewSession={(todo, text) => probe(`${id}:new:${todo}:${text}`)()}
        onSendToNewWorktreeSession={(todo, text) => probe(`${id}:worktree:${todo}:${text}`)()}
        onPersistTodos={(next, change) => {
          probe(`${id}:persist:${next.map((todo) => todo.id).join(",")}`)();
          if (change) probe(`${id}:change:${change.kind}:${change.kind === "create" ? change.text : change.id}`)();
          if (change?.kind === "complete") probe(`${id}:complete:${change.id}:${change.completed}`)();
          if (change?.kind === "edit") probe(`${id}:edit:${change.id}:${change.text}`)();
          todos.set(next);
        }}
      />
    </View>
  );
}

export function TodosSectionFixture() {
  useUIStore.setState({ isMobile: host.params.pointer !== "fine" });
  const translated = host.params.locale === "ar";
  const ready = signal(!translated);
  if (translated) void showLocale("ar").then(() => ready.set(true));
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {ready() ? todosSectionStates.map((state) => <Frame state={state} />) : null}
    </View>
  );
}
