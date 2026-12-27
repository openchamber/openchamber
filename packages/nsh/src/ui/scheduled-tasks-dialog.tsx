import { effect, Image, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import type { AccountDevices } from "@/components/session/scheduledTaskDevice";
import { createTaskRequestGate, mayCommitTaskList, mayEndTaskLoad } from "@/components/session/scheduledTasksRequests";
import { agentLabel } from "@/lib/agentLabel";
import type { ProjectEntry } from "@/lib/api/types";
import { getModelDisplayName } from "@/lib/modelDisplay";
import type { ScheduledTask, ScheduledTaskStatus } from "@/lib/scheduledTasksApi";
import { useConfigStore } from "@/stores/useConfigStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { currentIntlLocale, t, translate } from "../lib/i18n";
import { DateTimeFormat } from "../lib/i18n/intl";
import { select } from "../state/bind";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { cx } from "./class-names";
import { useConfirmDialog } from "./confirm-dialog";
import { Icon } from "./icon";
import { icons } from "./icons";
import type { IconName } from "./icons";
import { ProviderLogo } from "./provider-logo";
import { ScheduledTaskEditorDialog } from "./scheduled-task-editor-dialog";
import type { ScheduledTaskScopeOption } from "./scheduled-task-editor-dialog";
import type { ScheduledTaskEditorSources } from "./scheduled-task-editor-sources";
import { RunHereButton, ScheduledTaskRunnerLine } from "./scheduled-task-runner";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Select } from "./select";
import { Spinner } from "./spinner";
import { toast } from "./toast";

export type ScheduledTasksLeaveReason = "session" | "file";

export type ScheduledTaskRunResult = { sessionId?: string | null; directory?: string | null; persistError?: string | null; skipped?: string | null };

export type ScheduledTasksHost = {
  fetchScheduledTasks: (projectId: string) => Promise<ScheduledTask[]>;
  upsertScheduledTask: (projectId: string, task: Partial<ScheduledTask>) => Promise<void>;
  deleteScheduledTask: (projectId: string, taskId: string) => Promise<void>;
  deleteScheduledTaskLoopFile: (projectId: string, taskId: string) => Promise<void>;
  setLoopScheduledTaskEnabled: (projectId: string, taskId: string, enabled: boolean) => Promise<void>;
  runScheduledTaskNow: (projectId: string, taskId: string) => Promise<ScheduledTaskRunResult>;
  busyOf: (error: Error) => "running" | "queued" | null;
  subscribeScheduledTaskRan: (listener: (projectId: string) => void) => () => void;
  refreshSessions: () => Promise<void>;
  openSession: (sessionId: string) => void;
  openLoopFile: (projectPath: string, file: string) => void;
};

export type ScheduledTasksViewProps = {
  layout: "page" | "mobile";
  onLeave: (reason: ScheduledTasksLeaveReason) => void;
  host?: ScheduledTasksHost;
  projects?: ProjectEntry[];
  initialProjectId?: string;
  chatsAvailable?: boolean;
  chatsProjectId?: string;
  accountDevices?: AccountDevices | null;
  formatSchedule?: (schedule: ScheduledTask["schedule"]) => string;
  formatClockTime?: (value: number) => string;
  formatDirectoryName?: (path: string) => string;
  renderProjectIcon?: (project: ProjectEntry, glyphClass: string) => JSX.Element;
  agentColor?: (name: string) => string | undefined;
  confirmDelete?: (message: string, taskName: string) => Promise<boolean>;
  sessionTitle?: (sessionId: string) => string | undefined;
  editor?: ScheduledTaskEditorSources;
  testID?: string;
};

type StatusTone = "success" | "error" | "warning" | "muted";
type TaskStatusMeta = { tone: StatusTone; icon: IconName; spin?: boolean };

const SELECT_GLYPH = "size-4 shrink-0";
const RAIL_GLYPH = "size-3.5 shrink-0";

const STATUS_META = {
  success: { tone: "success", icon: "checkbox-circle" },
  error: { tone: "error", icon: "error-warning" },
  running: { tone: "warning", icon: "loader-4", spin: true },
  idle: { tone: "muted", icon: "pulse" },
  queued: { tone: "warning", icon: "pulse" },
  sent: { tone: "success", icon: "checkbox-circle" },
  skipped: { tone: "muted", icon: "pulse" },
  failed: { tone: "error", icon: "error-warning" },
  cancelled: { tone: "muted", icon: "pulse" },
} satisfies Record<ScheduledTaskStatus, TaskStatusMeta>;

const TONE_TEXT = { success: "text-status-success", error: "text-status-error", warning: "text-status-warning", muted: "" } satisfies Record<StatusTone, string>;

const statusLabelOf = (status: ScheduledTaskStatus) => {
  switch (status) {
    case "queued": return t("sessions.scheduledTasks.dialog.status.queued");
    case "sent": return t("sessions.scheduledTasks.dialog.status.sent");
    case "skipped": return t("sessions.scheduledTasks.dialog.status.skipped");
    case "failed": case "error": return t("sessions.scheduledTasks.dialog.status.error");
    case "cancelled": return t("sessions.scheduledTasks.dialog.status.cancelled");
    case "success": return t("sessions.scheduledTasks.dialog.status.success");
    case "running": return t("sessions.scheduledTasks.dialog.status.running");
    default: return t("sessions.scheduledTasks.dialog.status.idle");
  }
};

const formatRelativeTime = (value: number | undefined): string => {
  if (!value || !Number.isFinite(value)) return "";
  const diff = value - Date.now();
  const abs = Math.abs(diff);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  const future = diff >= 0;
  if (abs < minute) {
    return future ? t("sessions.scheduledTasks.dialog.relativeTime.inLessThanOneMinute") : t("sessions.scheduledTasks.dialog.relativeTime.justNow");
  }
  if (abs < hour) {
    const count = Math.round(abs / minute);
    return future ? t("sessions.scheduledTasks.dialog.relativeTime.inMinutes", { count }) : t("sessions.scheduledTasks.dialog.relativeTime.minutesAgo", { count });
  }
  const whole = abs < day ? Math.floor(abs / hour) : Math.floor(abs / day);
  const rest = abs < day ? Math.round((abs % hour) / minute) : Math.round((abs % day) / hour);
  const duration = abs < day ? (rest > 0 ? `${whole}h ${rest}m` : `${whole}h`) : (rest > 0 ? `${whole}d ${rest}h` : `${whole}d`);
  return future ? t("sessions.scheduledTasks.dialog.relativeTime.inDuration", { duration }) : t("sessions.scheduledTasks.dialog.relativeTime.durationAgo", { duration });
};

function ScheduledTaskNote(props: { message: string; tone: "warning" | "error" | "muted"; dimmed: boolean; testID?: string }) {
  const toneClass = {
    muted: "border-border bg-surface-muted text-muted-foreground",
    warning: "border-status-warning-border bg-status-warning-background text-status-warning",
    error: "border-status-error-border bg-status-error-background text-status-error",
  }[props.tone];
  return (
    <View testID={props.testID} class={cx("mt-3 flex-row items-start gap-2 rounded-md border p-2 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]", toneClass, props.dimmed && "opacity-60")}>
      <Icon name={props.tone === "error" ? "error-warning" : props.tone === "warning" ? "time" : "information"} class="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <Text class="min-w-0 shrink break-words">{props.message}</Text>
    </View>
  );
}

export function ScheduledTasksView(props: ScheduledTasksViewProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const storedProjects = select(useProjectsStore, (state) => state.projects);
  const activeProjectId = select(useProjectsStore, (state) => state.activeProjectId);
  const agents = select(useConfigStore, (state) => state.agents);
  const sessions = select(useGlobalSessionsStore, (state) => state.entityById);
  const timePreference = select(useUIStore, (state) => state.timeFormatPreference);
  const projects = () => props.projects ?? storedProjects();
  const chatsAvailable = () => props.chatsAvailable !== false;
  const chatsId = () => props.chatsProjectId ?? "openchamber:chats";
  const defaultClockTime = (value: number) => new DateTimeFormat(currentIntlLocale(), {
    hour: "numeric",
    minute: "2-digit",
    hour12: timePreference() === "auto" ? undefined : timePreference() === "12h",
  }).format(value);
  const clock = (value: number | undefined) => (value && Number.isFinite(value) ? (props.formatClockTime ?? defaultClockTime)(value) : "");
  const { confirm, dialog } = useConfirmDialog({ cancel: t("dialog.common.actions.cancel") }, props.testID ? `${props.testID}-confirm` : undefined);

  const selectedProjectID = signal("");
  const tasks = signal<ScheduledTask[]>([]);
  const loading = signal(true);
  const editorOpen = signal(false);
  const editorTask = signal<ScheduledTask | null>(null);
  const mutatingTaskID = signal<string | null>(null);
  const gate = createTaskRequestGate();
  let selectedProjectRef = "";
  let listOwnerRef = "";
  const editorOwner = signal("");

  const selectProjectScope = (next: string) => {
    selectedProjectRef = next;
    selectedProjectID.set(next);
  };

  const commitTaskList = (projectID: string, next: ScheduledTask[]) => {
    if (!mayCommitTaskList(projectID, selectedProjectRef)) return;
    listOwnerRef = projectID;
    tasks.set(next);
  };

  const reloadTasks = async (projectID: string, options?: { silent?: boolean }) => {
    if (!projectID) {
      commitTaskList("", []);
      loading.set(false);
      return;
    }
    const request = gate.begin(projectID);
    if (!options?.silent) loading.set(true);
    try {
      if (!props.host) throw new Error(t("sessions.scheduledTasks.dialog.toast.loadFailed"));
      const next = [...await props.host.fetchScheduledTasks(projectID)];
      if (!gate.isLatest(projectID, request)) return;
      next.sort((a, b) => {
        if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
        const byName = a.name.localeCompare(b.name);
        if (byName !== 0) return byName;
        return (a.state?.nextRunAt || Number.MAX_SAFE_INTEGER) - (b.state?.nextRunAt || Number.MAX_SAFE_INTEGER);
      });
      commitTaskList(projectID, next);
    } catch (error) {
      if (!gate.isLatest(projectID, request)) return;
      toast.error(error instanceof Error ? error.message : t("sessions.scheduledTasks.dialog.toast.loadFailed"));
      if (!options?.silent) commitTaskList(projectID, []);
    } finally {
      if (mayEndTaskLoad(gate, projectID, request, selectedProjectRef)) loading.set(false);
    }
  };

  effect(() => {
    const active = activeProjectId();
    const stored = storedProjects();
    const initial = props.initialProjectId;
    untracked(() => {
      const available = projects();
      const preferred = initial || available.find((project) => project.id === active)?.id
        || (props.projects ? available[0]?.id : stored[0]?.id) || (chatsAvailable() ? chatsId() : "");
      selectProjectScope(preferred);
      if (preferred) void reloadTasks(preferred);
      else {
        commitTaskList("", []);
        loading.set(false);
      }
    });
  });

  effect(() => {
    const projectID = selectedProjectID();
    const host = props.host;
    if (!host) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = host.subscribeScheduledTaskRan((ranProjectId) => {
      if (ranProjectId !== projectID) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { void reloadTasks(projectID, { silent: true }); }, 400);
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  });

  const handleSaveTask = async (draft: Partial<ScheduledTask>, targetProjectID: string) => {
    const owner = draft.id ? editorOwner() : "";
    const projectID = targetProjectID || owner || selectedProjectID();
    if (!projectID) throw new Error(t("sessions.scheduledTasks.dialog.error.chooseProjectFirst"));
    const host = props.host;
    if (!host) throw new Error(t("sessions.scheduledTasks.dialog.toast.updateFailed"));
    if (draft.id && owner && projectID !== owner) {
      const { id: originalTaskID, state: _state, ...moved } = draft;
      await host.upsertScheduledTask(projectID, moved);
      try {
        await host.deleteScheduledTask(owner, originalTaskID);
      } catch {
        toast.error(t("sessions.scheduledTasks.dialog.toast.moveLeftOriginal"));
      }
    } else {
      await host.upsertScheduledTask(projectID, draft);
    }
    if (selectedProjectID()) await reloadTasks(selectedProjectID());
    toast.success(t("sessions.scheduledTasks.dialog.toast.saved"));
  };

  const handleToggleEnabled = async (task: ScheduledTask, enabled: boolean) => {
    const projectID = listOwnerRef;
    const host = props.host;
    if (!projectID) return;
    mutatingTaskID.set(task.id);
    tasks.set(tasks().map((item) => (item.id === task.id ? { ...item, enabled, loopApproval: undefined } : item)));
    try {
      if (!host) throw new Error(t("sessions.scheduledTasks.dialog.toast.updateFailed"));
      if (task.loopFile) await host.setLoopScheduledTaskEnabled(projectID, task.id, enabled);
      else await host.upsertScheduledTask(projectID, { ...task, enabled });
      await reloadTasks(projectID, { silent: true });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("sessions.scheduledTasks.dialog.toast.updateFailed"));
      await reloadTasks(projectID, { silent: true });
    } finally {
      mutatingTaskID.set(null);
    }
  };

  const handleDeleteTask = async (task: ScheduledTask) => {
    const projectID = listOwnerRef;
    const host = props.host;
    if (!projectID) return;
    const message = task.loopFile
      ? t("sessions.scheduledTasks.dialog.confirm.deleteLoopFile", { taskName: task.name })
      : t("sessions.scheduledTasks.dialog.confirm.deleteTask", { taskName: task.name });
    const confirmed = props.confirmDelete
      ? await props.confirmDelete(message, task.name)
      : await confirm({ title: message, message: "", action: t("sessions.scheduledTasks.dialog.actions.deleteAria", { taskName: task.name }), destructive: true });
    if (!confirmed) return;
    mutatingTaskID.set(task.id);
    try {
      if (!host) throw new Error(t("sessions.scheduledTasks.dialog.toast.deleteFailed"));
      if (task.loopFile) await host.deleteScheduledTaskLoopFile(projectID, task.id);
      else await host.deleteScheduledTask(projectID, task.id);
      await reloadTasks(projectID, { silent: true });
      toast.success(t("sessions.scheduledTasks.dialog.toast.deleted"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("sessions.scheduledTasks.dialog.toast.deleteFailed"));
    } finally {
      mutatingTaskID.set(null);
    }
  };

  const handleEditTask = (task: ScheduledTask) => {
    if (!task.loopFile) {
      editorTask.set(task);
      editorOwner.set(listOwnerRef);
      editorOpen.set(true);
      return;
    }
    const owner = projects().find((project) => project.id === listOwnerRef);
    if (!owner?.path) return;
    props.host?.openLoopFile(owner.path, task.loopFile);
    props.onLeave("file");
  };

  const openLastRunSession = (task: ScheduledTask) => {
    const sessionId = task.state?.lastSessionId;
    if (!sessionId) return;
    props.host?.openSession(sessionId);
    props.onLeave("session");
  };

  const handleRunNow = async (task: ScheduledTask) => {
    const projectID = listOwnerRef;
    const host = props.host;
    if (!projectID) return;
    mutatingTaskID.set(task.id);
    try {
      if (!host) throw new Error(t("sessions.scheduledTasks.dialog.toast.runFailed"));
      const { sessionId, directory, persistError, skipped } = await host.runScheduledTaskNow(projectID, task.id);
      if (skipped) {
        await reloadTasks(projectID, { silent: true });
        toast.info(skipped);
        return;
      }
      await Promise.all([reloadTasks(projectID, { silent: true }), host.refreshSessions()]);
      if (persistError) toast.warning(t("sessions.scheduledTasks.dialog.toast.startedPersistWarning"));
      else toast.success(t("sessions.scheduledTasks.dialog.toast.started"));
      if (sessionId) {
        const project = projects().find((entry) => entry.id === projectID);
        useSessionUIStore.getState().setCurrentSession(sessionId, directory ?? project?.path ?? null);
        props.onLeave("session");
      }
    } catch (error) {
      const busy = error instanceof Error && host ? host.busyOf(error) : null;
      if (busy) {
        const startedAt = task.state?.lastRunAt;
        const message = busy === "queued"
          ? t("sessions.scheduledTasks.dialog.toast.alreadyQueued")
          : startedAt
            ? t("sessions.scheduledTasks.dialog.toast.alreadyRunningSince", { time: clock(startedAt) })
            : t("sessions.scheduledTasks.dialog.toast.alreadyRunning");
        toast.info(message, busy === "running" && task.state?.lastSessionId
          ? { action: { label: t("sessions.scheduledTasks.dialog.actions.openSession"), onClick: () => openLastRunSession(task) } }
          : undefined);
        return;
      }
      toast.error(error instanceof Error ? error.message : t("sessions.scheduledTasks.dialog.toast.runFailed"));
    } finally {
      mutatingTaskID.set(null);
    }
  };

  const projectLabelText = (project: ProjectEntry) => project.label?.trim() || (props.formatDirectoryName ?? ((path: string) => path))(project.path);

  const projectLabel = (project: ProjectEntry, glyphClass: string) => (
    <View class="min-w-0 flex-row items-center gap-1.5">
      {props.renderProjectIcon ? props.renderProjectIcon(project, glyphClass) : <Icon name="folder" class={cx(glyphClass, "text-muted-foreground")} />}
      <Text class="min-w-0 shrink truncate">{projectLabelText(project)}</Text>
    </View>
  );

  const chatsLabel = (glyphClass: string) => (
    <View class="min-w-0 flex-row items-center gap-1.5">
      <Icon name="chat-4" class={cx(glyphClass, "text-muted-foreground")} />
      <Text class="min-w-0 shrink truncate">{t("sessions.scheduledTasks.dialog.project.chats")}</Text>
    </View>
  );

  const hasScopes = () => chatsAvailable() || projects().length > 0;
  const selectedProject = () => projects().find((project) => project.id === selectedProjectID());
  const selectedProjectLabel = () => {
    if (selectedProjectID() === chatsId()) return t("sessions.scheduledTasks.dialog.project.chats");
    const project = selectedProject();
    return project ? projectLabelText(project) : t(hasScopes() ? "sessions.scheduledTasks.dialog.project.placeholder" : "sessions.scheduledTasks.dialog.project.empty");
  };

  const selectProject = (next: string) => {
    selectProjectScope(next);
    if (next) void reloadTasks(next);
    else {
      commitTaskList("", []);
      loading.set(false);
    }
  };

  const editorScopes = (): ScheduledTaskScopeOption[] => [
    ...(chatsAvailable() ? [{ id: chatsId(), label: chatsLabel(SELECT_GLYPH), title: t("sessions.scheduledTasks.dialog.project.chats") }] : []),
    ...projects().map((project) => ({ id: project.id, label: projectLabel(project, SELECT_GLYPH), title: projectLabelText(project) })),
  ];

  const projectSelector = () => (
    <View class="items-start gap-1">
      <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t("sessions.scheduledTasks.dialog.project.label")}</Text>
      <Select
        testID={id("project")}
        label={selectedProjectLabel()}
        value={selectedProjectID() || "__none"}
        triggerClass="w-full"
        placeholder={hasScopes() ? t("sessions.scheduledTasks.dialog.project.placeholder") : t("sessions.scheduledTasks.dialog.project.empty")}
        options={[
          ...(hasScopes() ? [] : [{ value: "__none", title: t("sessions.scheduledTasks.dialog.project.empty") }]),
          ...(chatsAvailable() ? [{ value: chatsId(), title: t("sessions.scheduledTasks.dialog.project.chats") }] : []),
          ...projects().map((project) => ({ value: project.id, title: projectLabelText(project) })),
        ]}
        renderOption={(option) => {
          if (option.value === chatsId()) return chatsLabel(SELECT_GLYPH);
          const project = projects().find((entry) => entry.id === option.value);
          return project ? projectLabel(project, SELECT_GLYPH) : <Text>{option.title}</Text>;
        }}
        renderValue={(option) => {
          if (option?.value === chatsId()) return chatsLabel(SELECT_GLYPH);
          const project = projects().find((entry) => entry.id === option?.value);
          return project ? projectLabel(project, SELECT_GLYPH) : <Text>{hasScopes() ? t("sessions.scheduledTasks.dialog.project.placeholder") : t("sessions.scheduledTasks.dialog.project.empty")}</Text>;
        }}
        onValueChange={(value) => selectProject(value === "__none" ? "" : value)}
      />
    </View>
  );

  const scopeButton = (scopeID: string, label: JSX.Element, name: string) => (
    <View
      testID={id(`scope-${scopeID}`)}
      role="button"
      accessibilityLabel={name}
      class={cx(
        "w-full min-w-0 flex-row items-center rounded-md px-2 py-1.5 text-start text-[13.5px] leading-[20px] focus-visible:ring-2 focus-visible:ring-ring",
        selectedProjectID() === scopeID ? "bg-interactive-selection text-foreground" : "text-muted-foreground hover:bg-interactive-hover/50 hover:text-foreground",
      )}
      onPress={() => selectProject(scopeID)}
    >
      {label}
    </View>
  );

  const modelLine = (task: ScheduledTask) => {
    const { providerID, modelID, variant, agent, useDefaults } = task.execution;
    if (useDefaults || !providerID || !modelID) return <Text class="min-w-0 shrink truncate">{t("sessions.scheduledTasks.dialog.usesDefaults")}</Text>;
    const agentName = agent?.trim();
    const known = agentName ? agents().find((entry) => entry.name === agentName) : undefined;
    const color = agentName ? props.agentColor?.(agentName) : undefined;
    return [
      <ProviderLogo providerId={providerID} alt={providerID} class="h-3 w-3 shrink-0" />,
      <Text class="min-w-0 shrink truncate">{[getModelDisplayName(null, modelID), variant?.trim()].filter(Boolean).join(" · ")}</Text>,
      agentName ? [
        <Text accessibilityElementsHidden>·</Text>,
        <Image src={icons["ai-agent"]} class="h-3 w-3 shrink-0 tint-current" style={color ? { tintColor: color } : undefined} />,
        <Text class="shrink-0 truncate" style={color ? { color } : undefined}>{agentLabel(known ?? { name: agentName, displayName: "" }, translate)}</Text>,
      ] : null,
    ];
  };

  const taskCard = (task: ScheduledTask) => {
    const isBusy = mutatingTaskID() === task.id;
    const status = task.state?.lastStatus || "idle";
    const meta: TaskStatusMeta = STATUS_META[status];
    const statusLabel = statusLabelOf(status);
    const nextAt = task.state?.nextRunAt;
    const lastAt = task.state?.lastRunAt;
    const card = (part: string) => id(`task-${task.id}-${part}`);
    return (
      <View testID={id(`task-${task.id}`)} class="rounded-lg border border-border p-4 transition-opacity">
        <View class={cx("min-w-0", !task.enabled && "opacity-60")}>
          <Text testID={card("name")} class="truncate text-[14px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-semibold text-foreground">{task.name}</Text>
          <Text class="truncate text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{props.formatSchedule ? props.formatSchedule(task.schedule) : task.schedule.cron ?? task.schedule.kind}</Text>
          <View
            class="min-w-0 flex-row items-center gap-1 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground"
            tooltip={task.execution.useDefaults ? undefined : <Text>{`${task.execution.providerID ?? ""}/${task.execution.modelID ?? ""}`}</Text>}
          >
            {modelLine(task)}
          </View>
          {task.targetSessionId ? (
            <Text class="truncate text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
              {`${t("sessions.scheduledTasks.editor.targetSession")}: ${props.sessionTitle?.(task.targetSessionId) || sessions().get(task.targetSessionId)?.title || task.targetSessionId}`}
            </Text>
          ) : null}
          {task.loopFile ? (
            <Text class="truncate text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground" tooltip={<Text>{task.loopFile}</Text>}>
              {t("sessions.scheduledTasks.dialog.loopFile.note", { file: task.loopFile })}
            </Text>
          ) : null}
          <ScheduledTaskRunnerLine task={task} devices={props.accountDevices ?? null} />
        </View>

        <View class={cx("mt-3 flex-row flex-wrap items-center gap-x-5 gap-y-1 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground", !task.enabled && "opacity-60")}>
          <View class="flex-row items-center gap-1.5">
            <Icon name="timer" class="h-3.5 w-3.5" />
            <Text class="font-medium text-foreground">{t("sessions.scheduledTasks.dialog.nextRun.label")}</Text>
            {nextAt ? [
              <Text class="text-foreground">{formatRelativeTime(nextAt)}</Text>,
              <Text class="text-muted-foreground/50">·</Text>,
              <Text>{clock(nextAt)}</Text>,
            ] : <Text>—</Text>}
          </View>
          <View testID={card("last")} class="flex-row items-center gap-1.5">
            <Icon name="history" class="h-3.5 w-3.5" />
            <Text class="font-medium text-foreground">{t("sessions.scheduledTasks.dialog.lastRun.label")}</Text>
            {status === "running" ? (
              <View class="flex-row items-center gap-1 text-status-warning">
                <Icon name="loader-4" class="h-3.5 w-3.5 animate-spin" />
                <Text>{t("sessions.scheduledTasks.dialog.lastRun.runningNow")}</Text>
              </View>
            ) : lastAt || status === "queued" ? [
              meta.tone !== "muted" ? (
                <View class={cx("flex-row items-center gap-1", TONE_TEXT[meta.tone])}>
                  {meta.spin ? <Spinner class="h-3.5 w-3.5" /> : <Icon name={meta.icon} class="h-3.5 w-3.5" />}
                  <Text>{statusLabel}</Text>
                </View>
              ) : status !== "idle" ? <Text>{statusLabel}</Text> : null,
              lastAt ? [<Text class="text-muted-foreground/50">·</Text>, <Text>{formatRelativeTime(lastAt)}</Text>] : null,
            ] : <Text>{t("sessions.scheduledTasks.dialog.lastRun.never")}</Text>}
          </View>
          {task.state?.lastRunIsolated ? (
            <View class="flex-row items-center gap-1.5" tooltip={task.state.lastRunBranch ? <Text>{task.state.lastRunBranch}</Text> : undefined}>
              <Icon name="git-branch" class="h-3.5 w-3.5" />
              <Text>
                {task.state.lastRunBranch
                  ? t("sessions.scheduledTasks.dialog.lastRun.isolatedBranch", { branch: task.state.lastRunBranch })
                  : t("sessions.scheduledTasks.dialog.lastRun.isolated")}
              </Text>
            </View>
          ) : null}
        </View>

        {task.state?.lastError ? (
          <ScheduledTaskNote
            testID={card("note")}
            message={task.state.lastError}
            tone={status === "queued" ? "warning" : status === "skipped" ? "muted" : "error"}
            dimmed={!task.enabled}
          />
        ) : null}

        <View class="mt-4 flex-row flex-wrap items-center justify-between gap-2">
          <View class="flex-row items-center gap-1">
            <View class={cx("flex-row items-center gap-2 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium", task.enabled ? "text-foreground" : "text-muted-foreground", isBusy && "opacity-50")}>
              <Checkbox
                testID={card("enabled")}
                checked={task.enabled}
                disabled={isBusy}
                ariaLabel={task.enabled
                  ? t("sessions.scheduledTasks.dialog.taskToggle.pauseAria", { taskName: task.name })
                  : t("sessions.scheduledTasks.dialog.taskToggle.enableAria", { taskName: task.name })}
                onChange={(enabled) => void handleToggleEnabled(task, enabled)}
              />
              <Text testID={card("toggle-label")} class={isBusy ? "cursor-not-allowed" : "cursor-pointer"} onPress={() => { if (!isBusy) void handleToggleEnabled(task, !task.enabled); }}>
                {task.enabled ? t("sessions.scheduledTasks.dialog.taskToggle.enabled") : t("sessions.scheduledTasks.dialog.taskToggle.paused")}
              </Text>
            </View>
            {task.loopApproval ? (
              <View
                role="image"
                accessibilityLabel={task.loopApproval === "outdated"
                  ? t("sessions.scheduledTasks.dialog.loopFile.changedSinceEnabled")
                  : t("sessions.scheduledTasks.dialog.loopFile.enableOnThisComputer")}
                class="text-muted-foreground"
              >
                <Icon name={task.loopApproval === "outdated" ? "file-edit" : "git-branch"} class="h-3.5 w-3.5" />
              </View>
            ) : null}
          </View>

          <View class="min-w-0 max-w-full shrink flex-row flex-wrap items-center gap-1.5">
            <RunHereButton task={task} devices={props.accountDevices ?? null} disabled={isBusy} onRunHere={() => void handleToggleEnabled(task, true)} />
            {task.state?.lastSessionId ? (
              <Button
                testID={card("open")}
                variant="ghost"
                size="sm"
                accessibilityLabel={t("sessions.scheduledTasks.dialog.actions.openSessionAria", { taskName: task.name })}
                onPress={() => openLastRunSession(task)}
              >
                <Icon name="chat-1" class="h-4 w-4" />
                <Text>{t("sessions.scheduledTasks.dialog.actions.openSession")}</Text>
              </Button>
            ) : null}
            <Button testID={card("run")} variant="outline" size="sm" disabled={isBusy} accessibilityLabel={t("sessions.scheduledTasks.dialog.actions.runNow")} onPress={() => void handleRunNow(task)}>
              <Icon name="play" class="h-4 w-4" />
              <Text>{t("sessions.scheduledTasks.dialog.actions.runNow")}</Text>
            </Button>
            <Button testID={card("edit")} variant="outline" size="sm" disabled={isBusy} accessibilityLabel={t("sessions.scheduledTasks.dialog.actions.editAria", { taskName: task.name })} onPress={() => handleEditTask(task)}>
              <Icon name="edit-2" class="h-4 w-4" />
              <Text>{t("sessions.scheduledTasks.dialog.actions.edit")}</Text>
            </Button>
            <Button testID={card("delete")} variant="destructive" size="sm" disabled={isBusy} accessibilityLabel={t("sessions.scheduledTasks.dialog.actions.deleteAria", { taskName: task.name })} onPress={() => void handleDeleteTask(task)}>
              <Icon name="delete-bin" class="h-4 w-4" />
            </Button>
          </View>
        </View>
      </View>
    );
  };

  const tasksList = () => (
    <View testID={id("list")} class="min-h-[280px]">
      {() => (loading() ? (
        <View testID={id("loading")} class="flex-row items-center gap-2 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
          <Icon name="loader-4" class="h-4 w-4 animate-spin" />
          <Text>{t("sessions.scheduledTasks.dialog.loading")}</Text>
        </View>
      ) : tasks().length === 0 ? (
        <Text testID={id("empty")} class="rounded-lg border border-dashed border-border p-4 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
          {selectedProjectID() ? t("sessions.scheduledTasks.dialog.empty.noTasks") : t("sessions.scheduledTasks.dialog.empty.selectProject")}
        </Text>
      ) : (
        <View class="gap-2.5">{tasks().map(taskCard)}</View>
      ))}
    </View>
  );

  const newTaskButton = (wide: boolean) => (
    <Button
      testID={id("new")}
      class={wide ? "w-full" : undefined}
      size={props.layout === "page" ? "sm" : "default"}
      disabled={!selectedProjectID()}
      accessibilityLabel={t("sessions.scheduledTasks.dialog.actions.newTask")}
      onPress={() => {
        editorTask.set(null);
        editorOwner.set("");
        editorOpen.set(true);
      }}
    >
      <Icon name="add" class="me-1 h-4 w-4" />
      <Text>{t("sessions.scheduledTasks.dialog.actions.newTask")}</Text>
    </Button>
  );

  return [
    props.layout === "mobile" ? (
      <View testID={props.testID} class="h-full min-h-0">
        <ScrollableOverlay outerClass="min-h-0 flex-1" class="px-4 py-4" contentClass="flex-col gap-4" disableHorizontal>
          <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t("sessions.scheduledTasks.dialog.description")}</Text>
          {projectSelector()}
          {tasksList()}
        </ScrollableOverlay>
        <View class="shrink-0 border-t border-edge px-4 pt-2 pb-2">{newTaskButton(true)}</View>
      </View>
    ) : (
      <View testID={props.testID} class="absolute inset-0 z-10 bg-background">
        <View class="min-h-0 flex-1 flex-row">
          <View class="w-60 shrink-0 border-e border-edge">
            <ScrollableOverlay outerClass="flex-1 min-h-0" class="gap-0.5 p-2" disableHorizontal>
              {() => [
                !hasScopes() ? <Text class="px-2 py-2 text-[12.5px] leading-[18px] text-muted-foreground">{t("sessions.scheduledTasks.dialog.project.empty")}</Text> : null,
                chatsAvailable() ? scopeButton(chatsId(), chatsLabel(RAIL_GLYPH), t("sessions.scheduledTasks.dialog.project.chats")) : null,
                ...projects().map((project) => scopeButton(project.id, projectLabel(project, RAIL_GLYPH), projectLabelText(project))),
              ]}
            </ScrollableOverlay>
          </View>
          <View class="min-w-0 flex-1">
            <View class="flex-row items-center px-6 pt-3">{newTaskButton(false)}</View>
            <ScrollableOverlay outerClass="min-h-0 flex-1" class="px-6 py-4" disableHorizontal>
              <View class="w-full max-w-3xl self-center">{tasksList()}</View>
            </ScrollableOverlay>
          </View>
        </View>
      </View>
    ),
    dialog,
    <ScheduledTaskEditorDialog
      {...props.editor}
      open={editorOpen()}
      task={editorTask()}
      projectId={editorOwner() || selectedProjectID()}
      scopes={editorScopes()}
      onOpenChange={(open: boolean) => editorOpen.set(open)}
      onSave={handleSaveTask}
    />,
  ];
}

export type ScheduledTasksDialogProps = Omit<ScheduledTasksViewProps, "layout" | "onLeave">;

export function ScheduledTasksDialog(props: ScheduledTasksDialogProps) {
  const open = select(useUIStore, (state) => state.isScheduledTasksDialogOpen);
  const leave = () => useUIStore.getState().setScheduledTasksDialogOpen(false);
  return () => (open() ? <ScheduledTasksView {...props} layout="page" onLeave={leave} /> : null);
}
