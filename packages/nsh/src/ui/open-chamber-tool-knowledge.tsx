import { Text, View } from "nsh";

import {
  knowledgeListedSchema,
  knowledgeSavedSchema,
  memoriesListedSchema,
  memoryReadSchema,
  memorySavedSchema,
} from "@/components/chat/message/parts/openChamberToolEnvelope";

import { t } from "../lib/i18n";
import { Icon } from "./icon";
import { isOwnProject, META, openKnowledge, panels, Paragraph, type BodyProps } from "./open-chamber-tool-model";
import { Actions, Field, List, ListRow, Section, Warning, type OpenActionInput } from "./tool-result-parts";

const memoryKind = (memory: { type?: "fact" | "preference" | "reference"; scope?: "global" | "project" }, replaced?: boolean) =>
  [
    memory.type === "fact"
      ? t("chat.toolPart.openchamber.memory.type.fact")
      : memory.type === "preference"
        ? t("chat.toolPart.openchamber.memory.type.preference")
        : memory.type === "reference"
          ? t("chat.toolPart.openchamber.memory.type.reference")
          : undefined,
    memory.scope === "global"
      ? t("chat.toolPart.openchamber.memory.scope.global")
      : memory.scope === "project"
        ? t("chat.toolPart.openchamber.memory.scope.project")
        : undefined,
    replaced ? t("chat.toolPart.openchamber.memory.replaced") : undefined,
  ]
    .filter(Boolean)
    .join(" · ");

export const memoryAction = (props: BodyProps): OpenActionInput | null =>
  panels(props) && props.directory
    ? { label: t("chat.toolPart.openchamber.open.memory"), icon: "brain", onOpen: () => openKnowledge(props.directory, "memory") }
    : null;

export const knowledgeAction = (props: BodyProps, tab: "todos" | "notes" | "plans"): OpenActionInput | null =>
  panels(props) && isOwnProject(props.call, props.directory) && props.directory
    ? { label: t("chat.toolPart.openchamber.open.knowledge"), icon: "sticky-note", onOpen: () => openKnowledge(props.directory, tab) }
    : null;
function TodoMark(props: { completed: boolean | undefined }) {
  return <Icon name={props.completed ? "checkbox-circle" : "checkbox-blank-circle"} class="size-3.5 shrink-0 text-muted-foreground" />;
}

export function MemorySavedBody(props: BodyProps) {
  const parsed = memorySavedSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const { memory, replaced, warning } = parsed.data;
  const kind = memoryKind(memory, replaced);
  return (
    <>
      {kind ? <Paragraph class="text-muted-foreground">{kind}</Paragraph> : null}
      {props.call.body ? <Paragraph>{props.call.body}</Paragraph> : null}
      <Warning text={warning} />
      <Actions open={memoryAction(props)} />
    </>
  );
}

export function KnowledgeSavedBody(props: BodyProps) {
  const parsed = knowledgeSavedSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const { todo, note, plan, warning } = parsed.data;
  const tab = todo ? "todos" : plan ? "plans" : "notes";
  return (
    <>
      {todo?.text ? (
        <View class={`min-w-0 flex-row items-start gap-2 ${META} text-foreground`}>
          <View class="mt-0.5">
            <TodoMark completed={todo.completed} />
          </View>
          <Text class="min-w-0 flex-1">{todo.text}</Text>
        </View>
      ) : null}
      {note?.body ? <Paragraph>{note.body}</Paragraph> : null}
      {plan?.path ? <Field label={t("chat.toolPart.openchamber.field.file")}>{plan.path}</Field> : null}
      <Warning text={warning} />
      <Actions open={knowledgeAction(props, tab)} />
    </>
  );
}
export function MemoriesListedBody(props: BodyProps) {
  const parsed = memoriesListedSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const { memories, globalUnavailable, projectUnavailable } = parsed.data;
  return (
    <>
      <Warning text={globalUnavailable ? t("chat.toolPart.openchamber.memory.globalUnavailable") : undefined} />
      <Warning text={projectUnavailable ? t("chat.toolPart.openchamber.memory.projectUnavailable") : undefined} />
      <List count={memories.length}>
        {memories.map((memory) => (
          <ListRow
            primary={memory.title ?? memory.memoryId}
            secondary={
              memory.scope === "global"
                ? t("chat.toolPart.openchamber.memory.scope.global")
                : memory.scope === "project"
                  ? t("chat.toolPart.openchamber.memory.scope.project")
                  : undefined
            }
          />
        ))}
      </List>
      <Actions open={memoryAction(props)} />
    </>
  );
}

export function KnowledgeListedBody(props: BodyProps) {
  const parsed = knowledgeListedSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const { todos, notes, plans } = parsed.data;
  const kind = props.call.kind;
  const tab = kind === "note" ? "notes" : kind === "plan" ? "plans" : kind === "todo" || todos.length > 0 ? "todos" : plans.length > 0 ? "plans" : "notes";
  const empty = todos.length + notes.length + plans.length === 0;
  return (
    <>
      {empty ? <List count={0}>{null}</List> : null}
      {todos.length > 0 ? (
        <Section label={t("chat.toolPart.openchamber.knowledge.todos")}>
          <List count={todos.length}>
            {todos.map((todo) => (
              <ListRow icon={<TodoMark completed={todo.completed} />} primary={todo.text ?? ""} title={todo.text} />
            ))}
          </List>
        </Section>
      ) : null}
      {notes.length > 0 ? (
        <Section label={t("chat.toolPart.openchamber.knowledge.notes")}>
          <List count={notes.length}>
            {notes.map((note) => (
              <ListRow primary={note.body?.split("\n")[0] ?? ""} title={note.body} />
            ))}
          </List>
        </Section>
      ) : null}
      {plans.length > 0 ? (
        <Section label={t("chat.toolPart.openchamber.knowledge.plans")}>
          <List count={plans.length}>
            {plans.map((plan) => (
              <ListRow
                primary={plan.title ?? plan.path ?? plan.id}
                secondary={plan.progress && plan.progress.total > 0 ? `${plan.progress.done}/${plan.progress.total}` : undefined}
                title={plan.path}
              />
            ))}
          </List>
        </Section>
      ) : null}
      <Actions open={knowledgeAction(props, tab)} />
    </>
  );
}
export function MemoryReadBody(props: BodyProps) {
  const parsed = memoryReadSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const { memory } = parsed.data;
  const kind = memoryKind(memory);
  return (
    <>
      {kind ? <Paragraph class="text-muted-foreground">{kind}</Paragraph> : null}
      {memory.title ? <Paragraph class="font-medium text-foreground">{memory.title}</Paragraph> : null}
      {memory.body ? <Paragraph>{memory.body}</Paragraph> : null}
      <Actions open={memoryAction(props)} />
    </>
  );
}
