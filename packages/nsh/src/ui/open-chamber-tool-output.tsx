import { Image, Text, View } from "nsh";
import type { JSX } from "nsh";
import { z } from "zod";

import type { ToolPopupContent } from "@/components/chat/message/types";
import type { ScheduledTask } from "@/lib/scheduledTasksApi";
import type { JsonValue, ToolInput, ToolPart } from "@/lib/opencode/model";
import { workflowRunSchema, type WorkflowRun } from "@/lib/workflows/model";
import {
  browserClickedSchema,
  browserInspectedSchema,
  browserNavigatedSchema,
  browserResizedSchema,
  browserScrolledSchema,
  browserSelectedSchema,
  browserSnapshotSchema,
  browserTypedSchema,
  dispatchedSchema,
  fileOpenedSchema,
  knowledgeListedSchema,
  knowledgeSavedSchema,
  linkedSchema,
  memoriesListedSchema,
  memoryReadSchema,
  memorySavedSchema,
  modelPreferencesSchema,
  modelsFoundSchema,
  movedSchema,
  pageOpenedSchema,
  projectsListedSchema,
  readOpenChamberCallInput,
  scheduledSchema,
  scheduleListedSchema,
  scheduleRanSchema,
  screenshotSchema,
  sessionMessagesSchema,
  sessionsListedSchema,
  sessionStatusSchema,
  tightestWindow,
  unlinkedSchema,
  usageSchema,
  workflowCheckedSchema,
  workflowListedSchema,
  workflowResultSchema,
  workflowSavedSchema,
  workflowStoppedSchema,
  workNamedSchema,
  type OpenChamberCallInput,
  type OpenChamberEnvelope,
} from "@/components/chat/message/parts/openChamberToolEnvelope";
import { useUIStore } from "@/stores/useUIStore";

import { t, translate } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { select } from "../state/bind";
import { GeneratedImages } from "./generated-images";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { icons } from "./icons";
import { Actions, Field, List, ListRow, RawToggleContext, Section, SessionLinkRow, Warning, WebLinkRow, type OpenActionInput } from "./tool-result-parts";
import { UsageProgressBar } from "./usage-progress-bar";
import { PrWatchedBody, WaitListedBody, WaitStartedBody } from "./wait-tool-output";

type Data = OpenChamberEnvelope["data"];
type UsageWindow = NonNullable<ReturnType<typeof tightestWindow>>["window"];
export type WorkflowRunLook = { icon: IconName; color?: string; labelKey: I18nKey };

export type OpenChamberToolOutputSupport = {
  panelsAvailable?: boolean;
  formatSchedule?: (schedule: ScheduledTask["schedule"]) => string;
  quotaDisplayMode?: "usage" | "remaining";
  formatQuotaResetLabel?: (resetAt: number | null | undefined, formatted: string | null | undefined, providerId: string) => string | null;
  formatQuotaRowValue?: (window: UsageWindow, percent: number | null) => string;
  formatWindowLabel?: (label: string) => string;
  workflowRunLook?: (state: WorkflowRun["state"]) => WorkflowRunLook;
  workflowRunDirectory?: (sessionId: string, runId: string) => string | undefined;
  openWorkflowRunInPanel?: (directory: string, sessionId: string, runId: string) => void;
  openSession?: (sessionId: string, directory: string) => void;
};

export type OpenChamberToolOutputProps = OpenChamberToolOutputSupport & {
  envelope: OpenChamberEnvelope;
  part: ToolPart;
  input: ToolInput | undefined;
  directory: string;
  isMobile: boolean;
  onShowPopup?: (content: ToolPopupContent) => void;
  rawToggle: JSX.Element;
};

type BodyProps = OpenChamberToolOutputSupport & { data: Data; call: OpenChamberCallInput; directory: string; isMobile: boolean };

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[14px] max-[1025px]:pointer-coarse:leading-[20px]";
const MICRO = "text-[12px] leading-[17px]";

const panels = (props: { panelsAvailable?: boolean; isMobile: boolean }) => props.panelsAvailable ?? !props.isMobile;

const isOwnProject = (call: OpenChamberCallInput, directory: string): boolean => !call.projectId && (!call.directory || call.directory === directory);

const openKnowledge = (directory: string, tab: "todos" | "notes" | "plans" | "memory") => {
  const store = useUIStore.getState();
  store.setProjectContextTab(tab);
  store.openContextPanelTab(directory, { mode: "notes" });
};

const openScheduled = () => useUIStore.getState().setScheduledTasksDialogOpen(true);

type LinkedEntry = z.infer<typeof linkedSchema>["linked"];

function LinkedRow(props: { linked: LinkedEntry }) {
  const { linked } = props;
  const repository = linked.id?.includes("#") ? linked.id.slice(0, linked.id.indexOf("#")) : undefined;
  const label = [linked.number ? `#${linked.number}` : undefined, linked.title].filter(Boolean).join(" ");
  return <WebLinkRow url={linked.url} icon={linked.kind === "issue" ? "record-circle" : "git-pull-request"} primary={label || linked.url} secondary={repository} />;
}

function Paragraph(props: { class?: string; children: string }) {
  return <Text class={`${META} ${props.class ?? "text-foreground"}`}>{props.children}</Text>;
}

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

const memoryAction = (props: BodyProps): OpenActionInput | null =>
  panels(props) && props.directory
    ? { label: t("chat.toolPart.openchamber.open.memory"), icon: "brain", onOpen: () => openKnowledge(props.directory, "memory") }
    : null;

const knowledgeAction = (props: BodyProps, tab: "todos" | "notes" | "plans"): OpenActionInput | null =>
  panels(props) && isOwnProject(props.call, props.directory) && props.directory
    ? { label: t("chat.toolPart.openchamber.open.knowledge"), icon: "sticky-note", onOpen: () => openKnowledge(props.directory, tab) }
    : null;

const scheduledAction = (props: BodyProps): OpenActionInput | null =>
  panels(props) && isOwnProject(props.call, props.directory)
    ? { label: t("chat.toolPart.openchamber.open.scheduled"), icon: "calendar-schedule", onOpen: openScheduled }
    : null;

const sessionAction = (props: BodyProps, sessionId: string, directory: string | undefined): OpenActionInput | null =>
  directory ? { label: t("chat.toolPart.openchamber.open.session"), icon: "chat-3", onOpen: () => props.openSession?.(sessionId, directory) } : null;

const scheduleText = (props: BodyProps, schedule: ScheduledTask["schedule"]) => props.formatSchedule?.(schedule) ?? "";

function TodoMark(props: { completed: boolean | undefined }) {
  return <Icon name={props.completed ? "checkbox-circle" : "checkbox-blank-circle"} class="size-3.5 shrink-0 text-muted-foreground" />;
}

function MemorySavedBody(props: BodyProps) {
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

function KnowledgeSavedBody(props: BodyProps) {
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

function ScheduledBody(props: BodyProps) {
  const parsed = scheduledSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const { task } = parsed.data;
  return (
    <>
      <Field label={t("chat.toolPart.openchamber.field.when")}>{scheduleText(props, task.schedule)}</Field>
      {task.enabled === false ? <Field label={t("chat.toolPart.openchamber.field.state")}>{t("chat.toolPart.openchamber.schedule.paused")}</Field> : null}
      <Actions open={scheduledAction(props)} />
    </>
  );
}

function NotifiedBody(props: BodyProps) {
  const { title, body } = props.call;
  if (!title && !body) return <Actions />;
  return (
    <>
      <View class={`min-w-0 flex-col ${META}`}>
        {title ? <Text class="font-medium text-foreground">{title}</Text> : null}
        {body ? <Text class="text-muted-foreground">{body}</Text> : null}
      </View>
      <Actions />
    </>
  );
}

function UsageBody(props: BodyProps) {
  const timeFormat = select(useUIStore, (state) => state.timeFormatPreference);
  return () => {
    const parsed = usageSchema.safeParse(props.data);
    if (!parsed.success) return null;
    void timeFormat();
    if (parsed.data.providers.length === 0) {
      return (
        <>
          <List count={0}>{null}</List>
          <Actions />
        </>
      );
    }
    return (
      <>
        <View class={`flex-col gap-2 ${META}`}>
          {parsed.data.providers.map((provider) => {
            const name = provider.providerName ?? provider.providerId;
            const tightest = provider.ok ? tightestWindow(provider) : null;
            if (!tightest) {
              return (
                <View class="flex-row items-center gap-x-3">
                  <Text class="w-[112px] shrink-0 truncate text-foreground">{name}</Text>
                  <Text class="min-w-0 flex-1 truncate text-muted-foreground" tooltip={provider.error ? <Text>{provider.error}</Text> : undefined}>
                    {provider.ok ? t("chat.toolPart.openchamber.usage.noLimit") : provider.error ?? t("chat.toolPart.openchamber.usage.failed")}
                  </Text>
                </View>
              );
            }
            const { key, window } = tightest;
            const percent = props.quotaDisplayMode === "remaining" ? window.remainingPercent : window.usedPercent;
            const reset = props.formatQuotaResetLabel?.(window.resetAt, window.resetAfterFormatted ?? window.resetAtFormatted, provider.providerId) ?? null;
            const windowLabel = props.formatWindowLabel?.(key) ?? key;
            const caption = [windowLabel, reset ? t("settings.usage.card.resetsAt", { time: reset }) : undefined].filter(Boolean).join(" · ");
            return (
              <View class="flex-row items-center gap-x-3">
                <Text class="w-[112px] shrink-0 truncate text-foreground">{name}</Text>
                <View class="min-w-[48px] flex-1">
                  {percent === null ? <View class="h-1.5" /> : <UsageProgressBar percent={percent} tonePercent={window.usedPercent} className="h-1.5" />}
                </View>
                <Text class="text-end tabular-nums text-foreground">{props.formatQuotaRowValue?.(window, percent) ?? ""}</Text>
                <Text class="max-w-[192px] truncate text-muted-foreground" tooltip={<Text>{caption}</Text>}>
                  {reset ?? ""}
                </Text>
              </View>
            );
          })}
        </View>
        <Actions />
      </>
    );
  };
}

function ProjectsListedBody(props: BodyProps) {
  const parsed = projectsListedSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const { projects } = parsed.data;
  return (
    <>
      <List count={projects.length}>
        {projects.map((project) => (
          <ListRow primary={project.label ?? project.path ?? project.id} secondary={project.label ? project.path : undefined} />
        ))}
      </List>
      <Actions />
    </>
  );
}

function SessionsListedBody(props: BodyProps) {
  const parsed = sessionsListedSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const { sessions } = parsed.data;
  return (
    <>
      <List count={sessions.length}>
        {sessions.map((session) => (
          <View class="min-w-0">
            <SessionLinkRow
              sessionId={session.id}
              directory={session.directory}
              title={session.title}
              secondary={session.directory?.split(/[\\/]/).filter(Boolean).pop()}
              child={Boolean(session.parentID)}
            />
          </View>
        ))}
      </List>
      <Actions />
    </>
  );
}

const modelLabel = (model: { providerID: string; modelID: string }) => `${model.providerID}/${model.modelID}`;

function ModelPreferencesBody(props: BodyProps) {
  const parsed = modelPreferencesSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const { defaultModel, defaultVariant, defaultAgent, favoriteModels, recentModels } = parsed.data;
  const defaults = [defaultModel, defaultVariant].filter(Boolean).join(" · ");
  return (
    <>
      {defaults ? <Field label={t("chat.toolPart.openchamber.field.defaultModel")}>{defaults}</Field> : null}
      {defaultAgent ? <Field label={t("chat.toolPart.openchamber.field.defaultAgent")}>{defaultAgent}</Field> : null}
      {favoriteModels.length > 0 ? <Field label={t("chat.toolPart.openchamber.field.favorites")}>{favoriteModels.map(modelLabel).join(", ")}</Field> : null}
      {recentModels.length > 0 ? <Field label={t("chat.toolPart.openchamber.field.recent")}>{recentModels.map(modelLabel).join(", ")}</Field> : null}
      <Actions />
    </>
  );
}

function ModelsFoundBody(props: BodyProps) {
  const parsed = modelsFoundSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const { models, total, next } = parsed.data;
  const more = total === undefined || next === undefined ? undefined : next === null ? 0 : total - next;
  return (
    <>
      <List count={models.length} more={more}>
        {models.map((model) => (
          <ListRow primary={model.name ?? model.id} secondary={model.provider} title={model.id} />
        ))}
      </List>
      <Actions />
    </>
  );
}

function MemoriesListedBody(props: BodyProps) {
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

function KnowledgeListedBody(props: BodyProps) {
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

function ScheduleListedBody(props: BodyProps) {
  const parsed = scheduleListedSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const { tasks } = parsed.data;
  return (
    <>
      <List count={tasks.length}>
        {tasks.map((task) => (
          <ListRow
            primary={task.name ?? task.id}
            secondary={[scheduleText(props, task.schedule), task.enabled === false ? t("chat.toolPart.openchamber.schedule.paused") : undefined]
              .filter(Boolean)
              .join(" · ")}
          />
        ))}
      </List>
      <Actions open={scheduledAction(props)} />
    </>
  );
}

function PageLink(props: { url: string; title: string | undefined }) {
  return <WebLinkRow url={props.url} icon="global" primary={props.title || props.url} secondary={props.title ? props.url : undefined} />;
}

function PageOpenedBody(props: BodyProps) {
  const parsed = pageOpenedSchema.safeParse(props.data);
  if (!parsed.success) return null;
  return (
    <>
      <PageLink url={parsed.data.url} title={parsed.data.title} />
      <Actions />
    </>
  );
}

function ScreenshotBody(props: BodyProps & { part: ToolPart; onShowPopup?: (content: ToolPopupContent) => void }) {
  const parsed = screenshotSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const { path, url, title } = parsed.data;
  return (
    <>
      {url ? <PageLink url={url} title={title} /> : null}
      <GeneratedImages part={props.part} paths={[path]} onShowPopup={props.onShowPopup} />
      <Actions />
    </>
  );
}

function MemoryReadBody(props: BodyProps) {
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

const SESSION_STATE_KEYS = {
  idle: "chat.toolPart.openchamber.session.state.idle",
  busy: "chat.toolPart.openchamber.session.state.busy",
  waiting: "chat.toolPart.openchamber.session.state.waiting",
} as const;

function SessionStatusBody(props: BodyProps) {
  const parsed = sessionStatusSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const { sessionId, directory, sessionStatus } = parsed.data;
  return (
    <>
      <Field label={t("chat.toolPart.openchamber.field.state")}>{translate(SESSION_STATE_KEYS[sessionStatus.type])}</Field>
      <Actions open={sessionAction(props, sessionId, directory)} />
    </>
  );
}

function SessionMessagesBody(props: BodyProps) {
  const parsed = sessionMessagesSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const { sessionId, directory, messages } = parsed.data;
  return (
    <>
      {messages.length === 0 ? (
        <List count={0}>{null}</List>
      ) : (
        <View class="min-w-0 flex-col gap-2">
          {messages.map((message) => (
            <View class="min-w-0 flex-col gap-0.5">
              <View class={`min-w-0 flex-row items-center gap-1.5 ${MICRO} text-muted-foreground`}>
                <Icon name={message.role === "user" ? "user-3" : "robot-2"} class="size-3 shrink-0" />
                <Text class="truncate">
                  {[
                    message.role === "user" ? t("chat.toolPart.openchamber.session.role.user") : t("chat.toolPart.openchamber.session.role.assistant"),
                    message.model,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </Text>
              </View>
              <Text class={`${META} line-clamp-4 text-foreground`} tooltip={<Text>{message.text}</Text>}>
                {message.text}
              </Text>
            </View>
          ))}
        </View>
      )}
      <Actions open={sessionAction(props, sessionId, directory)} />
    </>
  );
}

function WorkNamedBody(props: BodyProps) {
  const parsed = workNamedSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const { title, branch, named } = parsed.data;
  return (
    <>
      {title ? <Field label={t("chat.toolPart.openchamber.field.title")}>{title}</Field> : null}
      {branch ? <Field label={t("chat.toolPart.openchamber.field.branch")}>{branch}</Field> : null}
      {!named ? <Paragraph class="text-muted-foreground">{t("chat.toolPart.openchamber.work.kept")}</Paragraph> : null}
      <Actions />
    </>
  );
}

function FileOpenedBody(props: BodyProps) {
  const parsed = fileOpenedSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const { path } = parsed.data;
  return (
    <>
      <View>
        <ListRow icon={<Icon name="file-text" class="size-3.5 shrink-0 text-muted-foreground" />} primary={path.split(/[\\/]/).pop() ?? path} secondary={path} title={path} />
      </View>
      <Actions />
    </>
  );
}

function ScheduleRanBody(props: BodyProps) {
  const parsed = scheduleRanSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const { task, sessionId, directory, persistError } = parsed.data;
  return (
    <>
      <SessionLinkRow sessionId={sessionId} directory={directory} title={task.name} />
      <Warning text={persistError} />
      <Actions />
    </>
  );
}

const viewportText = (viewport: { width: number | null; height: number | null } | undefined, fill: string): string | undefined => {
  if (!viewport) return undefined;
  return viewport.width && viewport.height ? `${viewport.width} × ${viewport.height}` : fill;
};

function BrowserSnapshotBody(props: BodyProps) {
  const parsed = browserSnapshotSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const { url, title, elements, viewport, consoleProblems } = parsed.data;
  const size = viewportText(viewport, t("chat.toolPart.openchamber.browser.viewportFill"));
  return (
    <>
      {url ? <PageLink url={url} title={title} /> : null}
      {size ? <Field label={t("chat.toolPart.openchamber.field.viewport")}>{size}</Field> : null}
      <Field label={t("chat.toolPart.openchamber.field.elements")}>{String(elements.length)}</Field>
      {consoleProblems && consoleProblems.length > 0 ? (
        <Section label={t("chat.toolPart.openchamber.browser.console")}>
          {consoleProblems.map((problem) => (
            <Paragraph class={problem.level === "error" ? "text-status-error" : "text-status-warning"}>{problem.message}</Paragraph>
          ))}
        </Section>
      ) : null}
      <Actions />
    </>
  );
}

function BrowserElementBody(props: { label: string; target: string | undefined; url: string | undefined }) {
  return (
    <>
      {props.target ? <Field label={props.label}>{props.target}</Field> : null}
      {props.url ? <PageLink url={props.url} title={undefined} /> : null}
      <Actions />
    </>
  );
}

function BrowserScrolledBody(props: BodyProps) {
  const parsed = browserScrolledSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const { scrollY, maxScrollY, atTop, atBottom } = parsed.data;
  const position = atTop
    ? t("chat.toolPart.openchamber.browser.atTop")
    : atBottom
      ? t("chat.toolPart.openchamber.browser.atBottom")
      : t("chat.toolPart.openchamber.browser.scrollPosition", { position: Math.round(scrollY), max: Math.round(maxScrollY) });
  return (
    <>
      <Field label={t("chat.toolPart.openchamber.field.position")}>{position}</Field>
      <Actions />
    </>
  );
}

function BrowserInspectedBody(props: BodyProps) {
  const parsed = browserInspectedSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const { selector, tag, label, styles } = parsed.data;
  const entries = Object.entries(styles);
  return (
    <>
      <Field label={t("chat.toolPart.openchamber.field.element")}>{[tag, label].filter(Boolean).join(" · ") || selector}</Field>
      <Field label={t("chat.toolPart.openchamber.field.selector")}>
        <Text class="font-mono text-[12px] leading-[17px]">{selector}</Text>
      </Field>
      {entries.length > 0 ? (
        <Section label={t("chat.toolPart.openchamber.browser.styles")}>
          <View class="min-w-0 flex-col gap-0.5">
            {entries.map(([property, value]) => (
              <ListRow primary={property} secondary={value} />
            ))}
          </View>
        </Section>
      ) : null}
      <Actions />
    </>
  );
}

const answerText = (value: JsonValue | undefined): string | undefined => {
  if (value === undefined) return undefined;
  const plain = z.string().safeParse(value);
  return plain.success ? plain.data : JSON.stringify(value, null, 2);
};

function WorkflowRunState(props: { state: WorkflowRun["state"]; look?: OpenChamberToolOutputSupport["workflowRunLook"] }) {
  const look = props.look?.(props.state);
  if (!look) return <Text>{props.state}</Text>;
  return (
    <View class="flex-row items-center gap-1">
      <Image
        src={icons[look.icon]}
        accessibilityElementsHidden
        class="tint-current size-3.5 shrink-0"
        style={look.color ? { tintColor: look.color } : undefined}
      />
      <Text style={look.color ? { color: look.color } : undefined}>{translate(look.labelKey)}</Text>
    </View>
  );
}

const workflowAction = (props: BodyProps, sessionId: string, runId: string | undefined): OpenActionInput | null => {
  const directory = runId ? props.workflowRunDirectory?.(sessionId, runId) : undefined;
  return panels(props) && directory && runId
    ? { label: t("chat.toolPart.openchamber.open.workflow"), icon: "flow-chart", onOpen: () => props.openWorkflowRunInPanel?.(directory, sessionId, runId) }
    : null;
};

function WorkflowCheckedBody(props: BodyProps) {
  const parsed = workflowCheckedSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const { name, description, phases } = parsed.data;
  return (
    <>
      <Paragraph class="font-medium text-foreground">{name}</Paragraph>
      {description ? <Paragraph class="text-muted-foreground">{description}</Paragraph> : null}
      {phases.length > 0 ? (
        <Section label={t("chat.toolPart.openchamber.field.phases")}>
          <View class="min-w-0 flex-col gap-0.5">
            {phases.map((phase, index) => (
              <ListRow primary={`${index + 1}. ${phase}`} />
            ))}
          </View>
        </Section>
      ) : null}
      <Actions />
    </>
  );
}

function WorkflowStatusBody(props: BodyProps) {
  const parsed = workflowRunSchema.safeParse(props.data);
  const run = parsed.success ? parsed.data : null;
  if (!run) return null;
  const open = workflowAction(props, run.parentSessionId ?? "", run.id);
  const done = run.agents.filter((agent) => agent.state === "completed").length;
  return (
    <>
      <Paragraph class="font-medium text-foreground">{run.name}</Paragraph>
      <Field label={t("chat.toolPart.openchamber.field.state")}>
        <WorkflowRunState state={run.state} look={props.workflowRunLook} />
      </Field>
      {run.currentPhase ? <Field label={t("chat.toolPart.openchamber.field.phase")}>{run.currentPhase}</Field> : null}
      {run.agents.length > 0 ? (
        <Field label={t("chat.toolPart.openchamber.field.agents")}>{t("chat.toolPart.openchamber.workflow.agentsDone", { done, count: run.agents.length })}</Field>
      ) : null}
      {run.error ? <Paragraph class="text-status-error">{run.error}</Paragraph> : null}
      {run.resultPreview ? <Paragraph class="line-clamp-6 text-foreground">{run.resultPreview}</Paragraph> : null}
      <Actions open={open} />
    </>
  );
}

function WorkflowResultBody(props: BodyProps & { part: ToolPart }) {
  const parsed = workflowResultSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const answer = parsed.data;
  const open = workflowAction(props, props.part.sessionID, answer.runId);
  const text = answerText("agent" in answer ? answer.agent.result : answer.result);
  const error = "agent" in answer ? answer.agent.error : answer.error;
  return (
    <>
      {"agent" in answer ? <Field label={t("chat.toolPart.openchamber.field.agent")}>{answer.agent.label}</Field> : null}
      {"state" in answer ? (
        <Field label={t("chat.toolPart.openchamber.field.state")}>
          <WorkflowRunState state={answer.state} look={props.workflowRunLook} />
        </Field>
      ) : null}
      {error ? <Paragraph class="text-status-error">{error}</Paragraph> : null}
      {text ? <Paragraph>{text}</Paragraph> : null}
      <Actions open={open} />
    </>
  );
}

function WorkflowListedBody(props: BodyProps) {
  const parsed = workflowListedSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const { workflows, runs } = parsed.data;
  return (
    <>
      {workflows.length + runs.length === 0 ? <List count={0}>{null}</List> : null}
      {workflows.length > 0 ? (
        <Section label={t("chat.toolPart.openchamber.workflow.saved")}>
          <List count={workflows.length}>
            {workflows.map((workflow) => (
              <ListRow primary={workflow.name} secondary={workflow.error ?? workflow.description} />
            ))}
          </List>
        </Section>
      ) : null}
      {runs.length > 0 ? (
        <Section label={t("chat.toolPart.openchamber.workflow.runs")}>
          <List count={runs.length}>
            {runs.map((run) => (
              <ListRow primary={run.name} secondary={run.state ? <WorkflowRunState state={run.state} look={props.workflowRunLook} /> : undefined} />
            ))}
          </List>
        </Section>
      ) : null}
      <Actions />
    </>
  );
}

function WorkflowChangedBody(props: BodyProps & { part: ToolPart }) {
  const parsed = workflowStoppedSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const open = workflowAction(props, props.part.sessionID, parsed.data.runId);
  const { reused } = parsed.data;
  return (
    <>
      {reused ? <Paragraph class="text-muted-foreground">{t("chat.toolPart.openchamber.workflow.reused", { count: reused })}</Paragraph> : null}
      <Actions open={open} />
    </>
  );
}

function WorkflowSavedBody(props: BodyProps) {
  const parsed = workflowSavedSchema.safeParse(props.data);
  if (!parsed.success) return null;
  return (
    <>
      <Paragraph class="font-medium text-foreground">{parsed.data.name}</Paragraph>
      <Field label={t("chat.toolPart.openchamber.field.file")}>{parsed.data.path}</Field>
      <Actions />
    </>
  );
}

function DispatchedBody(props: BodyProps) {
  const parsed = dispatchedSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const { sessionId, directory, title, model, agent } = parsed.data;
  const label = [model?.providerID && model.modelID ? `${model.providerID}/${model.modelID}` : undefined, agent].filter(Boolean).join(" · ");
  return (
    <>
      <SessionLinkRow sessionId={sessionId} directory={directory} title={title} secondary={label || undefined} />
      <Actions />
    </>
  );
}

function MovedBody(props: BodyProps) {
  const parsed = movedSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const { worktree, directory } = parsed.data;
  const carried = props.call.carry ?? [];
  const folder = worktree?.path ?? directory;
  return (
    <>
      {worktree?.branch ? <Field label={t("chat.toolPart.openchamber.field.branch")}>{worktree.branch}</Field> : null}
      {folder ? <Field label={t("chat.toolPart.openchamber.field.folder")}>{folder}</Field> : null}
      {carried.length > 0 ? <Field label={t("chat.toolPart.openchamber.field.carried")}>{carried.join(", ")}</Field> : null}
      <Actions />
    </>
  );
}

function OpenChamberView(props: OpenChamberToolOutputProps) {
  const { data, action } = props.envelope;
  const body: BodyProps = { ...props, data, call: readOpenChamberCallInput(props.input) };
  switch (action) {
    case "projects.list": return <ProjectsListedBody {...body} />;
    case "session.list": return <SessionsListedBody {...body} />;
    case "models.list": return <ModelPreferencesBody {...body} />;
    case "models.search": return <ModelsFoundBody {...body} />;
    case "memory.list": return <MemoriesListedBody {...body} />;
    case "knowledge.list": return <KnowledgeListedBody {...body} />;
    case "schedule.list": return <ScheduleListedBody {...body} />;
    case "browser.open": return <PageOpenedBody {...body} />;
    case "browser.capture": return <ScreenshotBody {...body} part={props.part} onShowPopup={props.onShowPopup} />;
    case "memory.read": return <MemoryReadBody {...body} />;
    case "memory.delete": return <Actions open={memoryAction(body)} />;
    case "knowledge.show": return <Actions open={knowledgeAction(body, "plans")} />;
    case "knowledge.delete":
      return <Actions open={knowledgeAction(body, body.call.kind === "note" ? "notes" : body.call.kind === "plan" ? "plans" : "todos")} />;
    case "session.status": return <SessionStatusBody {...body} />;
    case "session.messages": return <SessionMessagesBody {...body} />;
    case "pr.watch": return <PrWatchedBody data={data} />;
    case "wait.start": return <WaitStartedBody data={data} />;
    case "wait.list": return <WaitListedBody data={data} />;
    case "pr.unwatch":
    case "wait.stop":
    case "browser.close": return <Actions />;
    case "work.name": return <WorkNamedBody {...body} />;
    case "file.open": return <FileOpenedBody {...body} />;
    case "schedule.run": return <ScheduleRanBody {...body} />;
    case "schedule.delete": return <Actions open={scheduledAction(body)} />;
    case "schedule.toggle": return <ScheduledBody {...body} />;
    case "browser.snapshot": return <BrowserSnapshotBody {...body} />;
    case "browser.click": {
      const parsed = browserClickedSchema.safeParse(data);
      return parsed.success ? (
        <BrowserElementBody label={t("chat.toolPart.openchamber.field.clicked")} target={parsed.data.label ?? parsed.data.clicked} url={parsed.data.url} />
      ) : null;
    }
    case "browser.type": {
      const parsed = browserTypedSchema.safeParse(data);
      return parsed.success ? <BrowserElementBody label={t("chat.toolPart.openchamber.field.typedInto")} target={parsed.data.selector} url={parsed.data.url} /> : null;
    }
    case "browser.select": {
      const parsed = browserSelectedSchema.safeParse(data);
      return parsed.success ? (
        <BrowserElementBody label={t("chat.toolPart.openchamber.field.selected")} target={parsed.data.label ?? parsed.data.value} url={parsed.data.url} />
      ) : null;
    }
    case "browser.scroll": return <BrowserScrolledBody {...body} />;
    case "browser.back":
    case "browser.forward": {
      const parsed = browserNavigatedSchema.safeParse(data);
      return parsed.success ? <BrowserElementBody label={t("chat.toolPart.openchamber.field.page")} target={parsed.data.title || undefined} url={undefined} /> : null;
    }
    case "browser.inspect": return <BrowserInspectedBody {...body} />;
    case "workflow.check": return <WorkflowCheckedBody {...body} />;
    case "workflow.status": return <WorkflowStatusBody {...body} />;
    case "workflow.result": return <WorkflowResultBody {...body} part={props.part} />;
    case "workflow.list": return <WorkflowListedBody {...body} />;
    case "workflow.stop":
    case "workflow.resume": return <WorkflowChangedBody {...body} part={props.part} />;
    case "workflow.save": return <WorkflowSavedBody {...body} />;
    case "browser.resize": {
      const parsed = browserResizedSchema.safeParse(data);
      return parsed.success ? (
        <BrowserElementBody
          label={t("chat.toolPart.openchamber.field.viewport")}
          target={viewportText(parsed.data.viewport, t("chat.toolPart.openchamber.browser.viewportFill"))}
          url={undefined}
        />
      ) : null;
    }
    case "session.link": {
      const parsed = linkedSchema.safeParse(data);
      return parsed.success ? (
        <>
          <LinkedRow linked={parsed.data.linked} />
          <Actions />
        </>
      ) : null;
    }
    case "session.unlink": {
      const parsed = unlinkedSchema.safeParse(data);
      return parsed.success ? (
        <>
          {parsed.data.unlinked.map((linked) => (
            <LinkedRow linked={linked} />
          ))}
          <Actions />
        </>
      ) : null;
    }
    case "session.create":
    case "session.send":
    case "session.fork":
    case "session.markDone":
    case "session.track": return <DispatchedBody {...body} />;
    case "session.moveToWorktree": return <MovedBody {...body} />;
    case "memory.save": return <MemorySavedBody {...body} />;
    case "knowledge.save": return <KnowledgeSavedBody {...body} />;
    case "schedule.create":
    case "schedule.update": return <ScheduledBody {...body} />;
    case "notify.send": return <NotifiedBody {...body} />;
    case "usage.read": return <UsageBody {...body} />;
    default: return null;
  }
}

export function OpenChamberToolOutput(props: OpenChamberToolOutputProps) {
  return (
    <RawToggleContext.Provider value={props.rawToggle}>
      <OpenChamberView {...props} />
    </RawToggleContext.Provider>
  );
}
