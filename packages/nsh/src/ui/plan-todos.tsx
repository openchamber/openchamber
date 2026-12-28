import { computed, effect, Scroll, signal, Text, untracked, View } from "nsh";
import type { ScrollbarTheme } from "nsh/base";

import { unfinishedDependencies, withTodoCompleted } from "@/components/session/project-context/todoList";
import { resolveProjectContextId } from "@/lib/projectContextApi";
import type { ProjectRef, ProjectTodoChange, ProjectTodoItem } from "@/lib/projectContextApi";
import { useProjectContextStore } from "@/stores/useProjectContextStore";

import { t } from "../lib/i18n";
import { NumberFormat } from "../lib/i18n/intl";
import { track } from "../state/bind";
import { Checkbox } from "./checkbox";
import { Icon } from "./icon";
import { toast } from "./toast";
import { scaled } from "./root-size";

export type PlanTodosProps = {
  projectRef: ProjectRef;
  planId: string;
  todos?: ProjectTodoItem[];
  saveTodos?: (project: ProjectRef, todos: ProjectTodoItem[], change?: ProjectTodoChange) => Promise<boolean>;
  defaultOpen?: boolean;
  testID?: string;
};

const NO_TODOS: ProjectTodoItem[] = [];
const COUNT_FORMAT = new NumberFormat("en", { useGrouping: false });
const LIST_MAX_HEIGHT = 192;
const LIST_SCROLLBAR = {
  mode: "always",
  vertical: {
    class: "absolute inset-y-0 end-0 w-2.5 p-0.5",
    thumbClass: "rounded-[6px] bg-oc-scrollbar-thumb hover:bg-oc-scrollbar-thumb-hover",
  },
} satisfies ScrollbarTheme;

function PlanTodoRow(props: {
  todo: ProjectTodoItem;
  byId: ReadonlyMap<string, ProjectTodoItem>;
  toggle: (id: string, completed: boolean) => void;
  testID?: string;
}) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const waitingLabel = computed(() => {
    const waitingFor = props.todo.completed ? [] : unfinishedDependencies(props.todo, props.byId);
    return waitingFor.length > 0
      ? t("rightSidebar.contextNotesTodo.todo.waitingFor", { todos: waitingFor.map((dependency) => dependency.text).join(", ") })
      : null;
  });

  return (
    <View testID={props.testID} class="flex-row items-start gap-2 py-0.5">
      <View class="h-6 justify-center">
        <Checkbox
          testID={id("check")}
          checked={props.todo.completed}
          class="focus-visible:ring-0 focus-visible:ring-offset-0 focus-visible:bg-interactive-hover"
          onChange={(completed) => props.toggle(props.todo.id, completed)}
          ariaLabel={t(props.todo.completed ? "contextTooltips.workspace.todo.reopenAria" : "rightSidebar.contextNotesTodo.todo.actions.markComplete", { text: props.todo.text })}
        />
      </View>
      <Text
        testID={id("text")}
        class={`min-w-0 flex-1 py-0.5 text-[13.5px] leading-[20.25px] break-words ${props.todo.completed ? "text-muted-foreground line-through" : "text-foreground"}`}
        style={{ textAlign: "auto" }}
      >
        {props.todo.text}
      </Text>
      {waitingLabel() ? (
        <View
          testID={id("lock")}
          accessibilityLabel={waitingLabel() ?? undefined}
          tooltip={<Text testID={id("hint")}>{waitingLabel()}</Text>}
          class="h-6 shrink-0 justify-center text-muted-foreground"
        >
          <Icon name="lock" class="size-3" />
        </View>
      ) : null}
    </View>
  );
}

export function PlanTodos(props: PlanTodosProps) {
  const open = signal(props.defaultOpen ?? true);
  const todos = () => props.todos ?? track(useProjectContextStore).entries[resolveProjectContextId(props.projectRef)]?.todos ?? NO_TODOS;
  const linked = computed(() => todos().filter((todo) => todo.planId === props.planId));
  const byId = computed(() => new Map(todos().map((todo) => [todo.id, todo])));
  const gutter = signal(false);
  const listWidth = signal(0);
  effect(() => {
    linked();
    listWidth();
    gutter.set(false);
  });
  const progress = computed(() => {
    const items = linked();
    const done = items.filter((todo) => todo.completed).length;
    return `${COUNT_FORMAT.format(done)}/${COUNT_FORMAT.format(items.length)}`;
  });
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  const toggle = (todoId: string, completed: boolean) => {
    const next = withTodoCompleted(untracked(todos), todoId, completed);
    if (!next) return;
    const save = props.saveTodos ?? useProjectContextStore.getState().saveTodos;
    const error = t("rightSidebar.contextNotesTodo.toast.saveNotesFailed");
    void save(props.projectRef, next, { kind: "complete", id: todoId, completed }).then((saved) => {
      if (!saved) toast.error(error);
    });
  };

  const hasTodos = computed(() => linked().length > 0);

  return () => !hasTodos() ? null : (
    <View testID={props.testID} class="shrink-0 border-t border-oc-edge-muted px-3 py-2">
      <View
        testID={id("trigger")}
        role="button"
        accessibilityLabel={`${t("planView.todos.title")} ${progress()}`}
        accessibilityState={{ expanded: open() }}
        onPress={() => open.set(!open())}
        class="self-start flex-row items-center gap-1 whitespace-nowrap text-[12.5px] leading-[18px] text-muted-foreground hover:text-foreground focus-visible:bg-interactive-hover"
      >
        <Icon name={open() ? "arrow-down-s" : "arrow-right-s"} class={`size-3.5 ${open() ? "" : "rtl:rotate-180"}`} />
        <Text testID={id("title")}>{t("planView.todos.title")}</Text>
        <Text testID={id("progress")} class="tabular-nums">{progress()}</Text>
      </View>
      {open() ? (
        <Scroll
          testID={id("list")}
          role="list"
          class="mt-1"
          style={{ maxHeight: scaled(LIST_MAX_HEIGHT) }}
          scrollbar={LIST_SCROLLBAR}
          contentClass={gutter() ? "w-full pe-2.5" : "w-full"}
          onLayout={({ bounds }) => listWidth.set(bounds.size.width)}
        >
          <View onLayout={({ bounds }) => gutter.set(bounds.size.height > scaled(LIST_MAX_HEIGHT))}>
            <Each of={linked()} key={(todo: ProjectTodoItem) => todo.id}>
              {(todo) => <PlanTodoRow todo={todo()} byId={byId()} toggle={toggle} testID={id(`row-${todo().id}`)} />}
            </Each>
          </View>
        </Scroll>
      ) : null}
    </View>
  );
}
