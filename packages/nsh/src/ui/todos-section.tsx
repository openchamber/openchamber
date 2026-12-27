import { cleanup, computed, effect, keymap, PanResponder, signal, Text, View } from "nsh";
import type { Bounds, InputRef, JSX } from "nsh";
import { Input } from "nsh/base";

import { insertTodoBeforeCompleted, sortTodosWithCompletedLast, unfinishedDependencies, withTodoCompleted } from "@/components/session/project-context/todoList";
import { PROJECT_TODO_TEXT_MAX_LENGTH } from "@/lib/projectContextApi";
import type { ProjectPlanLink, ProjectTodoChange, ProjectTodoItem } from "@/lib/projectContextApi";
import { matchesRankQuery } from "@/lib/search/fuzzySearch";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { Checkbox } from "./checkbox";
import { cx } from "./class-names";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { KnowledgeMenu, KnowledgeRowContextMenu, type KnowledgeMenuItem } from "./knowledge-actions";
import { KnowledgeComposer } from "./knowledge-composer";
import { INSTANT_TOOLTIP, rowTooltip } from "./row-tooltip";
import { TooltipView } from "./tooltip-hold";

const ACTION = "size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40";
const REVEAL = "opacity-0 group-hover/knowledge:opacity-100 group-has-focus-visible/knowledge:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100";
const LABEL = "text-[13.5px] leading-[20px]";
const MICRO = "text-[12px] leading-[17px]";
type Drag = { id: string; offset: number };

export type TodosSectionProps = {
  projectPath: string;
  todos: ProjectTodoItem[];
  plans: ProjectPlanLink[];
  onOpenPlan: (planId: string) => void;
  query: string;
  disabled: boolean;
  canCreateWorktree: boolean;
  sendingTodoId: string | null;
  onPersistTodos: (next: ProjectTodoItem[], change?: ProjectTodoChange) => void;
  onSendToCurrentSession: (todoText: string) => void;
  onSendToNewSession: (todoId: string, todoText: string) => void;
  onSendToNewWorktreeSession: (todoId: string, todoText: string) => void;
  maxLength?: number;
  draft?: Parameters<typeof KnowledgeComposer>[0]["draft"];
  testID?: string;
};

const part = (id: string | undefined, suffix: string) => id ? `${id}-${suffix}` : undefined;

function TodoTextEditor(props: {
  initial: string;
  label: string;
  maxLength: number;
  onCommit: (text: string) => void;
  onCancel: () => void;
  testID?: string;
}) {
  const initial = props.initial;
  const text = signal(initial);
  const focused = signal(false);
  const composing = signal(false);
  let done = false;
  let field: InputRef | undefined;
  const finish = (commit: boolean) => {
    if (done) return;
    done = true;
    const trimmed = text().trim();
    if (commit && trimmed && trimmed !== initial) props.onCommit(trimmed);
    else props.onCancel();
  };
  effect(() => {
    if (focused() && !composing()) return keymap.bind("escape", () => finish(false), { forFocus: true, when: "always", overFocused: true });
  });
  return (
    <Input
      testID={props.testID}
      ref={(ref) => { field = ref; }}
      multiline
      autoFocus
      submitBehavior="submit"
      accessibilityLabel={props.label}
      value={text()}
      onChange={({ value }) => text.set(value.replace(/\r?\n/g, " ").slice(0, props.maxLength))}
      onFocus={() => {
        focused.set(true);
        field?.setSelection(text().length, text().length);
      }}
      onCompositionChange={({ composing: active }) => composing.set(active)}
      onSubmit={() => finish(true)}
      onBlur={() => {
        focused.set(false);
        finish(true);
      }}
      class={`min-h-6 w-full min-w-0 bg-transparent py-0.5 text-foreground ${LABEL}`}
    />
  );
}

export function TodosSection(props: TodosSectionProps) {
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const editing = signal<string | null>(null);
  const drag = signal<Drag | null>(null);
  const layouts = signal(new Map<string, Bounds>());
  const planTitles = computed(() => new Map(props.plans.map((plan) => [plan.id, plan.title])));
  const byId = computed(() => new Map(props.todos.map((todo) => [todo.id, todo])));
  const visible = computed(() => props.todos.filter((todo) => matchesRankQuery([todo.text], props.query)));
  const empty = computed(() => visible().length === 0);
  const maxLength = () => props.maxLength ?? PROJECT_TODO_TEXT_MAX_LENGTH;
  const reveal = () => isMobile() ? "" : REVEAL;
  const id = (suffix: string) => part(props.testID, suffix);

  const dropTarget = (moving: Drag) => {
    const box = layouts().get(moving.id);
    if (!box) return moving.id;
    const center = box.origin.y + box.size.height / 2 + moving.offset;
    let best = moving.id;
    let distance = Number.POSITIVE_INFINITY;
    for (const { id } of visible()) {
      const next = layouts().get(id);
      if (!next) continue;
      const delta = Math.abs(next.origin.y + next.size.height / 2 - center);
      if (delta < distance) {
        distance = delta;
        best = id;
      }
    }
    return best;
  };
  const over = computed(() => {
    const moving = drag();
    return moving ? dropTarget(moving) : null;
  });
  const shiftOf = (id: string) => {
    const moving = drag();
    if (!moving) return 0;
    if (moving.id === id) return moving.offset;
    const items = visible();
    const row = items.findIndex((todo) => todo.id === id);
    const from = items.findIndex((todo) => todo.id === moving.id);
    const to = items.findIndex((todo) => todo.id === over());
    const height = layouts().get(moving.id)?.size.height ?? 0;
    if (from < row && row <= to) return -height;
    if (to <= row && row < from && to >= 0) return height;
    return 0;
  };
  const reorder = (moving: Drag) => {
    const overId = dropTarget(moving);
    if (moving.id === overId) return;
    const next = [...props.todos];
    const from = next.findIndex((todo) => todo.id === moving.id);
    const to = next.findIndex((todo) => todo.id === overId);
    if (from < 0 || to < 0) return;
    const [item] = next.splice(from, 1);
    if (!item) return;
    next.splice(to, 0, item);
    props.onPersistTodos(sortTodosWithCompletedLast(next));
  };
  const add = (trimmed: string) => {
    if (props.disabled) return false;
    const id = crypto.randomUUID();
    const text = trimmed.slice(0, maxLength());
    props.onPersistTodos(insertTodoBeforeCompleted(props.todos, { id, text, completed: false, createdAt: Date.now() }), { kind: "create", id, text });
    return true;
  };
  const complete = (id: string, completed: boolean) => {
    const next = withTodoCompleted(props.todos, id, completed);
    if (next) props.onPersistTodos(next, { kind: "complete", id, completed });
  };
  const edit = (id: string, text: string) => {
    editing.set(null);
    if (!byId().has(id)) return;
    props.onPersistTodos(props.todos.map((todo) => todo.id === id ? { ...todo, text } : todo), { kind: "edit", id, text });
  };
  const clear = () => {
    const next = props.todos.filter((todo) => !todo.completed);
    if (next.length !== props.todos.length) props.onPersistTodos(next);
  };

  function Row(input: { todo: ProjectTodoItem }) {
    const todo = () => input.todo;
    const todoId = todo().id;
    cleanup(() => {
      const next = new Map(layouts());
      if (next.delete(todoId)) layouts.set(next);
    });
    const rowID = (suffix: string) => id(`todo-${todoId}-${suffix}`);
    const plan = () => planTitles().get(todo().planId ?? "");
    const waiting = () => unfinishedDependencies(todo(), byId());
    const isEditing = () => editing() === todoId;
    const label = () => t("rightSidebar.contextNotesTodo.todo.actions.editAria", { text: todo().text });
    const waitingLabel = () => t("rightSidebar.contextNotesTodo.todo.waitingFor", { todos: waiting().map((item) => item.text).join(", ") });
    const menu = (): KnowledgeMenuItem[] => [
      { id: "edit", label: t("rightSidebar.contextNotesTodo.todo.menu.edit"), onSelect: () => editing.set(todoId) },
      ...(todo().completed ? [{ id: "clear-completed", label: t("rightSidebar.contextNotesTodo.todo.clearCompleted"), disabled: props.disabled, onSelect: clear }] : []),
      { id: "delete", label: t("rightSidebar.contextNotesTodo.todo.menu.delete"), destructive: true, onSelect: () => props.onPersistTodos(props.todos.filter((item) => item.id !== todoId), { kind: "delete", id: todoId }) },
    ];
    const pan = PanResponder.create({
      onMoveShouldSetPanResponder: (_event, gesture) => Math.hypot(gesture.dx, gesture.dy) >= 8,
      onPanResponderGrant: (_event, gesture) => drag.set({ id: todoId, offset: gesture.dy }),
      onPanResponderMove: (_event, gesture) => drag.set({ id: todoId, offset: gesture.dy }),
      onPanResponderRelease: (_event, gesture) => {
        drag.set(null);
        reorder({ id: todoId, offset: gesture.dy });
      },
      onPanResponderTerminate: () => drag.set(null),
    });
    return (
      <View
        testID={id(`todo-${todoId}`)}
        style={{ transform: [{ translateY: shiftOf(todoId) }] }}
        class={cx(drag()?.id === todoId && "z-10 opacity-60")}
        onLayout={({ bounds }) => {
          const previous = layouts().get(todoId);
          if (previous?.origin.y !== bounds.origin.y || previous.size.height !== bounds.size.height) {
            layouts.set(new Map(layouts()).set(todoId, bounds));
          }
        }}
      >
        <KnowledgeRowContextMenu
          testID={rowID("context")}
          items={menu()}
          disabled={isEditing()}
          render={(children: JSX.Element) => (
            <View class={cx("group/knowledge flex-row gap-1.5 rounded-md px-1 py-1", isEditing() ? "items-start" : "items-center")}>
              {children}
            </View>
          )}
        >
          <TooltipView
            closeOnLift
            testID={rowID("drag")}
            role="button"
            onPress={() => undefined}
            {...pan.panHandlers}
            accessibilityLabel={t("rightSidebar.contextNotesTodo.todo.actions.reorder", { text: todo().text })}
            tooltip={rowTooltip(t("contextTooltips.workspace.todo.reorder"), INSTANT_TOOLTIP)}
            class={cx("h-6 w-4 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground", reveal())}
          >
            <Icon name="draggable" class="size-3.5" />
          </TooltipView>
          <TooltipView closeOnLift class="h-6 justify-center" tooltip={rowTooltip(t(todo().completed ? "contextTooltips.workspace.todo.reopen" : "contextTooltips.workspace.todo.complete"), INSTANT_TOOLTIP)}>
            <Checkbox
              testID={rowID("check")}
              checked={todo().completed}
              onChange={(checked) => complete(todoId, checked)}
              ariaLabel={t(todo().completed ? "contextTooltips.workspace.todo.reopenAria" : "rightSidebar.contextNotesTodo.todo.actions.markComplete", { text: todo().text })}
            />
          </TooltipView>
          {isEditing() ? (
            <View class="min-w-0 flex-1">
              <TodoTextEditor testID={rowID("editor")} initial={todo().text} label={label()} maxLength={maxLength()} onCommit={(text) => edit(todoId, text)} onCancel={() => editing.set(null)} />
            </View>
          ) : (
            <View class="min-h-6 min-w-0 flex-1 flex-row items-center gap-2">
              <View testID={rowID("text")} role="button" accessibilityLabel={label()} class="min-w-0 shrink" onPress={() => editing.set(todoId)} tooltip={rowTooltip(todo().text, INSTANT_TOOLTIP)}>
                <Text class={cx("truncate text-start", LABEL, todo().completed ? "text-muted-foreground line-through" : "text-foreground")} style={{ writingDirection: "auto" }}>{todo().text}</Text>
              </View>
              {waiting().length > 0 && !todo().completed ? (
                <TooltipView closeOnLift testID={rowID("waiting")} accessibilityLabel={waitingLabel()} class="shrink-0 text-muted-foreground" tooltip={rowTooltip(waitingLabel(), INSTANT_TOOLTIP)}>
                  <Icon name="lock" class="size-3" />
                </TooltipView>
              ) : null}
              {plan() ? (
                <TooltipView
                  closeOnLift
                  testID={rowID("plan")}
                  role="button"
                  onPress={() => { const planId = todo().planId; if (planId) props.onOpenPlan(planId); }}
                  class="ms-auto min-w-12 max-w-[40%] shrink-[4] text-muted-foreground hover:text-foreground"
                  tooltip={rowTooltip(t("rightSidebar.contextNotesTodo.todo.openPlan"), INSTANT_TOOLTIP)}
                >
                  <Text class={cx("truncate", MICRO)} style={{ writingDirection: "auto" }}>{plan()}</Text>
                </TooltipView>
              ) : null}
            </View>
          )}
          <View class="-me-1 h-6 flex-row items-center gap-0.5">
            <DropdownMenu
              align="end"
              testID={rowID("send-menu")}
              contentClass="w-56"
              trigger={
                <TooltipView
                  closeOnLift
                  testID={rowID("send")}
                  role="button"
                  disabled={props.sendingTodoId === todoId}
                  accessibilityLabel={t("rightSidebar.contextNotesTodo.todo.actions.send", { text: todo().text })}
                  tooltip={rowTooltip(t("contextTooltips.workspace.todo.send"), INSTANT_TOOLTIP)}
                  class={cx(ACTION, reveal())}
                >
                  <Icon name="send-plane" class="size-3.5" />
                </TooltipView>
              }
            >
              <DropdownMenuItem testID={rowID("send-current")} label={t("rightSidebar.contextNotesTodo.todo.sendMenu.currentSession")} onSelect={() => props.onSendToCurrentSession(todo().text)} />
              <DropdownMenuItem testID={rowID("send-new")} label={t("rightSidebar.contextNotesTodo.todo.sendMenu.newSession")} onSelect={() => props.onSendToNewSession(todoId, todo().text)} />
              <DropdownMenuItem testID={rowID("send-worktree")} label={t("rightSidebar.contextNotesTodo.todo.sendMenu.newWorktreeSession")} disabled={!props.canCreateWorktree} onSelect={() => props.onSendToNewWorktreeSession(todoId, todo().text)} />
            </DropdownMenu>
            <KnowledgeMenu testID={rowID("more")} items={menu()} />
          </View>
        </KnowledgeRowContextMenu>
      </View>
    );
  }

  return (
    <View testID={props.testID} class={cx("flex-col gap-2", !empty() && "mb-2")}>
      <KnowledgeComposer
        testID={id("composer")}
        placeholder={t("rightSidebar.contextNotesTodo.todo.inputPlaceholder")}
        addLabel={t("rightSidebar.contextNotesTodo.todo.addAria")}
        maxLength={maxLength()}
        projectPath={props.projectPath}
        draftKind="todo"
        disabled={props.disabled}
        draft={props.draft}
        onSubmit={add}
      />
      {empty() ? (
        <Text testID={id("empty")} class="px-1 text-[12.5px] leading-[18px] text-muted-foreground">
          {props.query.trim()
            ? t("rightSidebar.contextNotesTodo.search.noResults", { query: props.query.trim() })
            : t("rightSidebar.contextNotesTodo.todo.empty")}
        </Text>
      ) : (
        <View testID={id("list")} role="list" class="flex-col">
          <Each of={visible()} key={(todo) => todo.id}>{(todo) => <Row todo={todo()} />}</Each>
        </View>
      )}
    </View>
  );
}
