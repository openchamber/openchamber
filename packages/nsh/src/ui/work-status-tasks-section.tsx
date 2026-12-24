import { computed, effect, Text, View } from "nsh";

import { TODO_STATUS_ICON } from "@/components/chat/todoStatus";
import type { SessionTodo } from "@/stores/useSessionTodosStore";

import { t } from "../lib/i18n";
import { NumberFormat } from "../lib/i18n/intl";
import { Icon } from "./icon";
import { ScrollableOverlay } from "./scrollable-overlay";
import { WorkStatusCollapsibleSection, WorkStatusRow } from "./work-status-primitives";
import { WorkStatusTouch } from "./work-status-touch";

export type WorkStatusTasksSectionProps = {
  sessionId: string | null;
  todos?: readonly SessionTodo[];
  reportPresence?: (id: string, present: boolean) => void;
  touch?: boolean;
  testID?: string;
};

type VisibleTodo = SessionTodo & { status: Exclude<SessionTodo["status"], "cancelled"> };

const STATUS_RANK = {
  in_progress: 0,
  pending: 1,
  completed: 2,
} satisfies Record<VisibleTodo["status"], number>;

const COUNTS = new NumberFormat("en", { useGrouping: false });

function TaskRow(props: { todo: VisibleTodo; touch?: boolean; testID?: string }) {
  const done = () => props.todo.status === "completed";
  const icon = () => TODO_STATUS_ICON[props.todo.status];
  return (
    <WorkStatusRow
      testID={props.testID}
      touch={props.touch}
      leading={
        <View class={`shrink-0 items-center justify-center ${props.touch ? "size-5" : "size-[0.8125rem]"}`}>
          <Icon
            name={icon().name}
            class={`${props.touch ? "size-4" : "size-3"} ${icon().color ? (done() ? "text-status-success" : "text-status-info") : ""}`}
          />
        </View>
      }
      muted={done()}
      label={<Text class={done() ? "line-through" : undefined}>{props.todo.content}</Text>}
      labelDir="auto"
      tooltip={props.todo.content}
    />
  );
}

export function WorkStatusTasksSection(props: WorkStatusTasksSectionProps) {
  const inTouch = WorkStatusTouch();
  const touch = () => props.touch ?? inTouch;
  const visibleTodos = computed(() => {
    const todos = props.sessionId ? props.todos ?? [] : [];
    return todos
      .filter((todo): todo is VisibleTodo => todo.status !== "cancelled")
      .sort((left, right) => STATUS_RANK[left.status] - STATUS_RANK[right.status]);
  });
  const present = computed(() => visibleTodos().length > 0);
  const activeTodo = computed(() => visibleTodos().find((todo) => todo.status === "in_progress"));
  const summary = computed(() => {
    const todos = visibleTodos();
    const doneCount = todos.filter((todo) => todo.status === "completed").length;
    return `${COUNTS.format(doneCount)}/${COUNTS.format(todos.length)}`;
  });

  effect(() => {
    const report = props.reportPresence;
    report?.("tasks", present());
    return () => report?.("tasks", false);
  });

  const partID = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const viewportHeight = () => Math.min(288, visibleTodos().length * (touch() ? 44 : 26));
  const preview = () => {
    const todo = activeTodo();
    return todo ? <TaskRow todo={todo} touch={touch()} testID={partID("preview")} /> : null;
  };

  return (
    <If when={present()}>
      <WorkStatusCollapsibleSection
        id="tasks"
        testID={props.testID}
        title={t("chat.workStatus.section.tasks")}
        icon="list-check-2"
        summary={summary()}
        defaultExpanded
        touch={touch()}
        collapsedContent={preview()}
      >
        <ScrollableOverlay
          testID={partID("list")}
          frameTestID={partID("list-frame")}
          outerClass={`max-h-72 h-[${viewportHeight()}px]`}
          disableHorizontal
        >
          <Each of={visibleTodos()} key={(todo, index) => `${index}-${todo.content}`}>
            {(todo, index) => <TaskRow todo={todo()} touch={touch()} testID={partID(`row-${index()}`)} />}
          </Each>
        </ScrollableOverlay>
      </WorkStatusCollapsibleSection>
    </If>
  );
}
