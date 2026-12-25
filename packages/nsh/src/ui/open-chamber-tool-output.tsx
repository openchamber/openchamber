import { Text, View } from "nsh";
import type { JSX } from "nsh";
import { z } from "zod";

import type { ToolPopupContent } from "@/components/chat/message/types";
import type { ScheduledTask } from "@/lib/scheduledTasksApi";
import type { ToolInput, ToolPart } from "@/lib/opencode/model";
import {
  browserClickedSchema,
  browserNavigatedSchema,
  browserResizedSchema,
  browserSelectedSchema,
  browserTypedSchema,
  dispatchedSchema,
  fileOpenedSchema,
  linkedSchema,
  modelPreferencesSchema,
  modelsFoundSchema,
  movedSchema,
  projectsListedSchema,
  readOpenChamberCallInput,
  scheduledSchema,
  scheduleListedSchema,
  scheduleRanSchema,
  sessionMessagesSchema,
  sessionsListedSchema,
  sessionStatusSchema,
  tightestWindow,
  unlinkedSchema,
  usageSchema,
  workNamedSchema,
  type OpenChamberEnvelope,
} from "@/components/chat/message/parts/openChamberToolEnvelope";
import { useUIStore } from "@/stores/useUIStore";

import { t, translate } from "../lib/i18n";
import { select } from "../state/bind";
import { Icon } from "./icon";
import { Actions, Field, List, ListRow, RawToggleContext, SessionLinkRow, Warning, WebLinkRow, type OpenActionInput } from "./tool-result-parts";
import { UsageProgressBar } from "./usage-progress-bar";
import { PrWatchedBody, WaitListedBody, WaitStartedBody } from "./wait-tool-output";
import type { OpenChamberToolOutputSupport, BodyProps } from "./open-chamber-tool-model";
import { META, panels, Paragraph, isOwnProject } from "./open-chamber-tool-model";
import { WorkflowCheckedBody, WorkflowStatusBody, WorkflowResultBody, WorkflowListedBody, WorkflowChangedBody, WorkflowSavedBody } from "./open-chamber-tool-workflows";
import { memoryAction, knowledgeAction, MemorySavedBody, KnowledgeSavedBody, MemoriesListedBody, KnowledgeListedBody, MemoryReadBody } from "./open-chamber-tool-knowledge";
import { PageOpenedBody, ScreenshotBody, viewportText, BrowserSnapshotBody, BrowserElementBody, BrowserScrolledBody, BrowserInspectedBody } from "./open-chamber-tool-browser";

export type OpenChamberToolOutputProps = OpenChamberToolOutputSupport & {
  envelope: OpenChamberEnvelope;
  part: ToolPart;
  input: ToolInput | undefined;
  directory: string;
  isMobile: boolean;
  onShowPopup?: (content: ToolPopupContent) => void;
  rawToggle: JSX.Element;
};
const MICRO = "text-[12px] leading-[17px]";

const openScheduled = () => useUIStore.getState().setScheduledTasksDialogOpen(true);

type LinkedEntry = z.infer<typeof linkedSchema>["linked"];

function LinkedRow(props: { linked: LinkedEntry }) {
  const { linked } = props;
  const repository = linked.id?.includes("#") ? linked.id.slice(0, linked.id.indexOf("#")) : undefined;
  const label = [linked.number ? `#${linked.number}` : undefined, linked.title].filter(Boolean).join(" ");
  return <WebLinkRow url={linked.url} icon={linked.kind === "issue" ? "record-circle" : "git-pull-request"} primary={label || linked.url} secondary={repository} />;
}

const scheduledAction = (props: BodyProps): OpenActionInput | null =>
  panels(props) && isOwnProject(props.call, props.directory)
    ? { label: t("chat.toolPart.openchamber.open.scheduled"), icon: "calendar-schedule", onOpen: openScheduled }
    : null;

const sessionAction = (props: BodyProps, sessionId: string, directory: string | undefined): OpenActionInput | null =>
  directory ? { label: t("chat.toolPart.openchamber.open.session"), icon: "chat-3", onOpen: () => props.openSession?.(sessionId, directory) } : null;

const scheduleText = (props: BodyProps, schedule: ScheduledTask["schedule"]) => props.formatSchedule?.(schedule) ?? "";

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
