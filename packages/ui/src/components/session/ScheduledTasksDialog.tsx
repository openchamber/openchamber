import * as React from 'react';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { useConfirmDialog } from '@/components/ui/confirm-dialog';
import { Switch } from '@/components/ui/switch';
import { toast } from '@/components/ui';
import { Icon } from "@/components/icon/Icon";
import { StableLabel } from '@/components/ui/StableLabel';
import { Spinner } from "@/components/ui/spinner";
import type { IconName } from "@/components/icon/icons";
import { useUIStore } from '@/stores/useUIStore';
import { formatTimeForPreference } from '@/lib/timeFormat';
import type { TimeFormatPreference } from '@/stores/useUIStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useProjectsInSidebarOrder } from '@/components/session/sidebar/list/useProjectsInSidebarOrder';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { refreshGlobalSessions, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import { openSession } from '@/lib/router/openSessionFromRoute';
import { PROJECT_ICON_MAP, resolveProjectColor, ProjectIconImage } from '@/lib/projectMeta';
import { useThemeSystem } from '@/contexts/useThemeSystem';
import { cn, formatDirectoryName } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';
import type { ProjectEntry } from '@/lib/api/types';
import {
  deleteScheduledTask,
  deleteScheduledTaskLoopFile,
  fetchScheduledTasks,
  ScheduledTaskBusyError,
  ScheduledTaskSettledError,
  ScheduledTaskUncertainError,
  ScheduledTaskWaitingError,
  setLoopScheduledTaskEnabled,
  upsertScheduledTask,
  type ScheduledTask,
  type ScheduledTaskStatus,
} from '@/lib/scheduledTasksApi';
import { ScheduledTaskNote } from './ScheduledTaskNote';
import { ScheduledTaskEditorDialog } from './ScheduledTaskEditorDialog';
import { ScheduledTaskProjectColumn, ScheduledTaskProjectSheetPicker } from './ScheduledTaskProjectPicker';
import type { ScheduledTaskScope } from './scheduledTaskProjects';
import { useScheduledTaskCounts } from '@/hooks/useScheduledTaskCounts';
import { getModelDisplayName } from '@/lib/modelDisplay';
import { agentLabel } from '@/lib/agentLabel';
import { useAgentColors } from '@/hooks/useAgentColors';
import { ProviderLogo } from '@/components/ui/ProviderLogo';
import { useConfigStore } from '@/stores/useConfigStore';
import { useFilesViewTabsStore } from '@/stores/useFilesViewTabsStore';
import { CHAT_DRAFT_PROJECT_ID } from '@/lib/chatDirectories';
import { isVSCodeRuntime } from '@/lib/desktop';
import { createTaskRequestGate, mayCommitTaskList, mayEndTaskLoad } from './scheduledTasksRequests';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { formatSchedule } from './scheduledTaskSchedule';
import { RunHereButton, ScheduledTaskRunnerLine } from './ScheduledTaskRunner';
import { useAccountDevices } from './scheduledTaskDevice';
import { useScheduledTaskRunRequest } from './useScheduledTaskRunRequest';


const TaskModelLine: React.FC<{ task: ScheduledTask }> = ({ task }) => {
  const { t } = useI18n();
  const getAgentColor = useAgentColors();
  const agents = useConfigStore((state) => state.agents);
  const { providerID, modelID, variant, agent, useDefaults } = task.execution;
  if (useDefaults || !providerID || !modelID) {
    return <span className="truncate">{t('sessions.scheduledTasks.dialog.usesDefaults')}</span>;
  }
  const agentName = agent?.trim();
  const knownAgent = agentName ? agents.find((entry) => entry.name === agentName) : undefined;
  return (
    <>
      <ProviderLogo providerId={providerID} alt={providerID} className="h-3 w-3 shrink-0" />
      <span className="min-w-0 truncate">
        {[getModelDisplayName(null, modelID), variant?.trim()].filter(Boolean).join(' · ')}
      </span>
      {agentName ? (
        <>
          <span aria-hidden="true">·</span>
          <Icon name="ai-agent" className="h-3 w-3 shrink-0" style={{ color: getAgentColor(agentName).color }} />
          <span className="shrink-0 truncate" style={{ color: getAgentColor(agentName).color }}>
            {agentLabel(knownAgent ?? { name: agentName, displayName: '' }, t)}
          </span>
        </>
      ) : null}
    </>
  );
};


const WAITING_TOAST_MS = 15_000;

const formatClockTime = (value: number | undefined, timeFormatPreference: TimeFormatPreference): string => {
  if (!value || !Number.isFinite(value)) {
    return '';
  }
  return formatTimeForPreference(value, timeFormatPreference);
};

const formatRelativeTime = (value: number | undefined, t: ReturnType<typeof useI18n>['t']): string => {
  if (!value || !Number.isFinite(value)) {
    return '';
  }
  const diff = value - Date.now();
  const abs = Math.abs(diff);
  const minute = 60_000;
  const hour = 60 * minute;
  const future = diff >= 0;
  if (abs < minute) {
    return future ? t('sessions.scheduledTasks.dialog.relativeTime.inLessThanOneMinute') : t('sessions.scheduledTasks.dialog.relativeTime.justNow');
  }
  const minutes = Math.round(abs / minute);
  if (minutes < 60) {
    return future
      ? t('sessions.scheduledTasks.dialog.relativeTime.inMinutes', { count: minutes })
      : t('sessions.scheduledTasks.dialog.relativeTime.minutesAgo', { count: minutes });
  }
  if (minutes < 24 * 60) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    const body = m > 0 ? `${h}h ${m}m` : `${h}h`;
    return future
      ? t('sessions.scheduledTasks.dialog.relativeTime.inDuration', { duration: body })
      : t('sessions.scheduledTasks.dialog.relativeTime.durationAgo', { duration: body });
  }
  const hours = Math.round(abs / hour);
  const d = Math.floor(hours / 24);
  const h = hours % 24;
  const body = h > 0 ? `${d}d ${h}h` : `${d}d`;
  return future
    ? t('sessions.scheduledTasks.dialog.relativeTime.inDuration', { duration: body })
    : t('sessions.scheduledTasks.dialog.relativeTime.durationAgo', { duration: body });
};

type StatusTone = 'success' | 'error' | 'warning' | 'muted';

type TaskStatusMeta = { tone: StatusTone; Icon: IconName };
const STATUS_META = {
  success: { tone: 'success', Icon: 'checkbox-circle' },
  error: { tone: 'error', Icon: 'error-warning' },
  running: { tone: 'warning', Icon: 'loader-4' },
  idle: { tone: 'muted', Icon: 'pulse' },
  queued: { tone: 'warning', Icon: 'pulse' },
  sent: { tone: 'success', Icon: 'checkbox-circle' },
  skipped: { tone: 'muted', Icon: 'pulse' },
  failed: { tone: 'error', Icon: 'error-warning' },
  cancelled: { tone: 'muted', Icon: 'pulse' },
} satisfies Record<ScheduledTaskStatus, TaskStatusMeta>;

const TaskTargetLine: React.FC<{ sessionId: string }> = ({ sessionId }) => {
  const { t } = useI18n();
  const session = useGlobalSessionsStore((state) => state.entityById.get(sessionId));
  return <p className="truncate typography-meta text-muted-foreground">{t('sessions.scheduledTasks.editor.targetSession')}: {session?.title || sessionId}</p>;
};

const LoopApprovalMark: React.FC<{ reason: NonNullable<ScheduledTask['loopApproval']> }> = ({ reason }) => {
  const { t } = useI18n();
  const label = reason === 'outdated'
    ? t('sessions.scheduledTasks.dialog.loopFile.changedSinceEnabled')
    : t('sessions.scheduledTasks.dialog.loopFile.enableOnThisComputer');
  return (
    <span role="img" aria-label={label} title={label} className="inline-flex text-muted-foreground">
      <Icon name={reason === 'outdated' ? 'file-edit' : 'git-branch'} className="h-3.5 w-3.5" />
    </span>
  );
};

export type ScheduledTasksLeaveReason = 'session' | 'file';

export function ScheduledTasksView({ layout, onLeave }: {
  layout: 'page' | 'mobile';
  onLeave: (reason: ScheduledTasksLeaveReason) => void;
}) {
  const { t } = useI18n();
  const timeFormatPreference = useUIStore((state) => state.timeFormatPreference);
  const storedProjects = useProjectsStore((state) => state.projects);
  const projects = useProjectsInSidebarOrder(storedProjects);
  const activeProjectID = useProjectsStore((state) => state.getActiveProject()?.id ?? '');
  const homeDirectory = useDirectoryStore((state) => state.homeDirectory);
  const { currentTheme } = useThemeSystem();

  const [selectedProjectID, setSelectedProjectID] = React.useState<string>('');
  const selectedProjectRef = React.useRef<string>('');
  const pickedProjectRef = React.useRef<{ projectID: string; activeProjectID: string } | null>(null);
  const listOwnerRef = React.useRef<string>('');
  const [taskRequestGate] = React.useState(createTaskRequestGate);
  const editorOwnerRef = React.useRef<string>('');
  const [tasks, setTasks] = React.useState<ScheduledTask[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [editorOpen, setEditorOpen] = React.useState(false);
  const [editorTask, setEditorTask] = React.useState<ScheduledTask | null>(null);
  const [mutating, setMutating] = React.useState<{ taskID: string; action: 'toggle' | 'delete' | 'run' } | null>(null);
  const chatsAvailable = !isVSCodeRuntime();
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  const { requestRun, dismissSendAgain, sendAgainDialog } = useScheduledTaskRunRequest(listOwnerRef, selectedProjectRef);
  const accountDevices = useAccountDevices(tasks);
  const { counts, countsSettled, recordCount } = useScheduledTaskCounts();

  const projectName = React.useCallback(
    (project: ProjectEntry) => project.label?.trim() || formatDirectoryName(project.path, homeDirectory || undefined),
    [homeDirectory],
  );

  const renderProjectLabel = React.useCallback((project: ProjectEntry) => {
    const displayLabel = projectName(project);
    const projectIconName = project.icon ? PROJECT_ICON_MAP[project.icon] : null;
    const iconColor = resolveProjectColor(project.color) ?? undefined;
    const fallbackIcon = projectIconName ? (
      <Icon name={projectIconName} className="h-3.5 w-3.5 shrink-0" style={iconColor ? { color: iconColor } : undefined} />
    ) : (
      <Icon name="folder" className="h-3.5 w-3.5 shrink-0 text-muted-foreground"  style={iconColor ? { color: iconColor } : undefined}/>
    );

    return (
      <span className="inline-flex min-w-0 items-center gap-1.5">
        {project.iconImage ? (
          <span
            className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center overflow-hidden rounded-[3px]"
            style={project.iconBackground ? { backgroundColor: project.iconBackground } : undefined}
          >
            <ProjectIconImage
              project={{ id: project.id, iconImage: project.iconImage ?? null }}
              options={{
                themeVariant: currentTheme.metadata.variant,
                iconColor: currentTheme.colors.surface.foreground,
              }}
              className="h-full w-full object-contain"
              fallback={fallbackIcon}
            />
          </span>
        ) : fallbackIcon}
        <span className="truncate">{displayLabel}</span>
      </span>
    );
  }, [projectName, currentTheme.metadata.variant, currentTheme.colors.surface.foreground]);

  const selectProjectScope = React.useCallback((nextProjectID: string) => {
    if (nextProjectID !== selectedProjectRef.current) dismissSendAgain();
    selectedProjectRef.current = nextProjectID;
    setSelectedProjectID(nextProjectID);
  }, [dismissSendAgain]);

  const commitTaskList = React.useCallback((projectID: string, nextTasks: ScheduledTask[]) => {
    if (!mayCommitTaskList(projectID, selectedProjectRef.current)) {
      return;
    }
    listOwnerRef.current = projectID;
    setTasks(nextTasks);
  }, []);

  const reloadTasks = React.useCallback(async (projectID: string, options?: { silent?: boolean }) => {
    if (!projectID) {
      commitTaskList('', []);
      setLoading(false);
      return;
    }
    const request = taskRequestGate.begin(projectID);
    if (!options?.silent) {
      setLoading(true);
    }
    try {
      const nextTasks = await fetchScheduledTasks(projectID);
      if (!taskRequestGate.isLatest(projectID, request)) {
        return;
      }
      nextTasks.sort((a, b) => {
        if (a.enabled !== b.enabled) {
          return a.enabled ? -1 : 1;
        }
        const byName = a.name.localeCompare(b.name);
        if (byName !== 0) {
          return byName;
        }
        return (a.state?.nextRunAt || Number.MAX_SAFE_INTEGER) - (b.state?.nextRunAt || Number.MAX_SAFE_INTEGER);
      });
      recordCount(projectID, nextTasks.length);
      commitTaskList(projectID, nextTasks);
    } catch (error) {
      if (!taskRequestGate.isLatest(projectID, request)) {
        return;
      }
      toast.error(error instanceof Error ? error.message : t('sessions.scheduledTasks.dialog.toast.loadFailed'));
      if (!options?.silent) {
        commitTaskList(projectID, []);
      }
    } finally {
      if (mayEndTaskLoad(taskRequestGate, projectID, request, selectedProjectRef.current)) {
        setLoading(false);
      }
    }
  }, [commitTaskList, recordCount, taskRequestGate, t]);

  React.useEffect(() => {
    const picked = pickedProjectRef.current;
    const keepsPick = picked !== null && picked.activeProjectID === activeProjectID && (picked.projectID === CHAT_DRAFT_PROJECT_ID
      ? chatsAvailable
      : storedProjects.some((project) => project.id === picked.projectID));
    if (!keepsPick) pickedProjectRef.current = null;
    const nextProjectID = keepsPick
      ? picked.projectID
      : activeProjectID || storedProjects[0]?.id || (chatsAvailable ? CHAT_DRAFT_PROJECT_ID : '');
    selectProjectScope(nextProjectID);
    void reloadTasks(nextProjectID);
  }, [activeProjectID, storedProjects, chatsAvailable, reloadTasks, selectProjectScope]);

  React.useEffect(() => {
    let timeoutID: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = subscribeOpenchamberEvents((event) => {
      if (event.type !== 'scheduled-task-ran') {
        return;
      }
      if (event.projectId !== selectedProjectID) {
        return;
      }
      if (timeoutID) {
        clearTimeout(timeoutID);
      }
      timeoutID = setTimeout(() => {
        void reloadTasks(selectedProjectID, { silent: true });
      }, 400);
    });
    return () => {
      if (timeoutID) {
        clearTimeout(timeoutID);
      }
      unsubscribe();
    };
  }, [selectedProjectID, reloadTasks]);

  const handleSaveTask = React.useCallback(async (taskDraft: Partial<ScheduledTask>, targetProjectID: string) => {
    const ownerProjectID = taskDraft.id ? editorOwnerRef.current : '';
    const projectID = targetProjectID || ownerProjectID || selectedProjectID;
    if (!projectID) {
      throw new Error(t('sessions.scheduledTasks.dialog.error.chooseProjectFirst'));
    }
    if (taskDraft.id && ownerProjectID && projectID !== ownerProjectID) {
      const { id: originalTaskID, state: _state, ...movedTask } = taskDraft;
      recordCount(projectID, (await upsertScheduledTask(projectID, movedTask)).length);
      try {
        recordCount(ownerProjectID, (await deleteScheduledTask(ownerProjectID, originalTaskID)).length);
      } catch {
        toast.error(t('sessions.scheduledTasks.dialog.toast.moveLeftOriginal'));
      }
    } else {
      recordCount(projectID, (await upsertScheduledTask(projectID, taskDraft)).length);
    }
    if (selectedProjectID) {
      await reloadTasks(selectedProjectID);
    }
    toast.success(t('sessions.scheduledTasks.dialog.toast.saved'));
  }, [selectedProjectID, recordCount, reloadTasks, t]);

  const handleToggleEnabled = React.useCallback(async (task: ScheduledTask, enabled: boolean) => {
    const projectID = listOwnerRef.current;
    if (!projectID) {
      return;
    }
    setMutating({ taskID: task.id, action: 'toggle' });
    setTasks((prev) => prev.map((item) => (item.id === task.id ? { ...item, enabled, loopApproval: undefined } : item)));
    try {
      if (task.loopFile) {
        await setLoopScheduledTaskEnabled(projectID, task.id, enabled);
      } else {
        await upsertScheduledTask(projectID, { ...task, enabled });
      }
      await reloadTasks(projectID, { silent: true });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('sessions.scheduledTasks.dialog.toast.updateFailed'));
      await reloadTasks(projectID, { silent: true });
    } finally {
      setMutating(null);
    }
  }, [reloadTasks, t]);

  const handleDeleteTask = React.useCallback(async (task: ScheduledTask) => {
    const projectID = listOwnerRef.current;
    if (!projectID) {
      return;
    }
    const confirmed = await confirm({
      title: t('sessions.scheduledTasks.dialog.actions.deleteAria', { taskName: task.name }),
      message: task.loopFile
        ? t('sessions.scheduledTasks.dialog.confirm.deleteLoopFile', { taskName: task.name })
        : t('sessions.scheduledTasks.dialog.confirm.deleteTask', { taskName: task.name }),
      object: task.name,
      action: t('sessions.sidebar.bulkActions.delete'),
      destructive: true,
    });
    if (!confirmed) {
      return;
    }

    setMutating({ taskID: task.id, action: 'delete' });
    try {
      if (task.loopFile) {
        await deleteScheduledTaskLoopFile(projectID, task.id);
      } else {
        await deleteScheduledTask(projectID, task.id);
      }
      await reloadTasks(projectID, { silent: true });
      toast.success(t('sessions.scheduledTasks.dialog.toast.deleted'));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('sessions.scheduledTasks.dialog.toast.deleteFailed'));
    } finally {
      setMutating(null);
    }
  }, [confirm, reloadTasks, t]);

  const handleEditTask = React.useCallback((task: ScheduledTask) => {
    if (!task.loopFile) {
      setEditorTask(task);
      editorOwnerRef.current = listOwnerRef.current;
      setEditorOpen(true);
      return;
    }
    const ownerProject = projects.find((project) => project.id === listOwnerRef.current);
    if (!ownerProject?.path) {
      return;
    }
    useFilesViewTabsStore.getState().setSelectedPath(ownerProject.path, task.loopFile, { allowOutsideRoot: true });
    useUIStore.getState().openContextFile(ownerProject.path, task.loopFile);
    onLeave('file');
  }, [projects, onLeave]);

  const openRunSession = React.useCallback((sessionId: string) => {
    void openSession(sessionId);
    if (!useGlobalSessionsStore.getState().entityById.has(sessionId)) {
      void refreshGlobalSessions().then(() => openSession(sessionId));
    }
    onLeave('session');
  }, [onLeave]);

  const openLastRunSession = React.useCallback((task: ScheduledTask) => {
    if (task.state?.lastSessionId) openRunSession(task.state.lastSessionId);
  }, [openRunSession]);

  const handleRunNow = React.useCallback(async (task: ScheduledTask) => {
    const projectID = listOwnerRef.current;
    if (!projectID) {
      return;
    }
    setMutating({ taskID: task.id, action: 'run' });
    try {
      const run = await requestRun(projectID, task);
      if (!run) {
        return;
      }
      const { sessionId, directory, persistError, skipped, waitsForInbox } = run;
      if (skipped) {
        await reloadTasks(projectID, { silent: true });
        toast.info(skipped);
        return;
      }
      await Promise.all([
        reloadTasks(projectID, { silent: true }),
        refreshGlobalSessions(),
      ]);
      if (waitsForInbox) {
        toast.info(t('sessions.scheduledTasks.dialog.toast.queuedBehindMessages'), { duration: WAITING_TOAST_MS });
      } else if (persistError) {
        toast.warning(t('sessions.scheduledTasks.dialog.toast.startedPersistWarning'));
      } else {
        toast.success(t('sessions.scheduledTasks.dialog.toast.started'));
      }
      if (sessionId) {
        const project = projects.find((entry) => entry.id === projectID);
        useSessionUIStore.getState().setCurrentSession(sessionId, directory ?? project?.path ?? null);
        onLeave('session');
      }
    } catch (error) {
      if (error instanceof ScheduledTaskBusyError && error.waitsForInbox) {
        const targetSessionId = task.targetSessionId;
        toast.info(t('sessions.scheduledTasks.dialog.toast.queuedBehindMessages'), {
          duration: WAITING_TOAST_MS,
          ...(targetSessionId && {
            action: { label: t('sessions.scheduledTasks.dialog.actions.openSession'), onClick: () => openRunSession(targetSessionId) },
          }),
        });
        return;
      }
      if (error instanceof ScheduledTaskBusyError) {
        const startedAt = task.state?.lastRunAt;
        const message = error.busy === 'queued'
          ? t('sessions.scheduledTasks.dialog.toast.alreadyQueued')
          : startedAt
            ? t('sessions.scheduledTasks.dialog.toast.alreadyRunningSince', { time: formatClockTime(startedAt, timeFormatPreference) })
            : t('sessions.scheduledTasks.dialog.toast.alreadyRunning');
        toast.info(message, error.busy === 'running' && task.state?.lastSessionId
          ? { action: { label: t('sessions.scheduledTasks.dialog.actions.openSession'), onClick: () => openLastRunSession(task) } }
          : undefined);
        return;
      }
      if (error instanceof ScheduledTaskWaitingError) {
        toast.info(error.taskChanged
          ? t('sessions.scheduledTasks.dialog.toast.waitingInSessionChanged')
          : t('sessions.scheduledTasks.dialog.toast.waitingInSession'), {
          duration: WAITING_TOAST_MS,
          action: { label: t('sessions.scheduledTasks.dialog.actions.openSession'), onClick: () => openRunSession(error.sessionId) },
        });
        return;
      }
      if (error instanceof ScheduledTaskUncertainError || error instanceof ScheduledTaskSettledError) {
        await reloadTasks(projectID, { silent: true });
        toast.info(error instanceof ScheduledTaskSettledError
          ? t('sessions.scheduledTasks.dialog.toast.sendAgainSettled')
          : t('sessions.scheduledTasks.dialog.toast.sendAgainChanged'));
        return;
      }
      toast.error(error instanceof Error ? error.message : t('sessions.scheduledTasks.dialog.toast.runFailed'));
    } finally {
      setMutating((current) => (current?.taskID === task.id ? null : current));
    }
  }, [projects, reloadTasks, requestRun, onLeave, t, timeFormatPreference, openLastRunSession, openRunSession]);

  const chatsLabel = (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <Icon name="chat-4" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      <span className="truncate">{t('sessions.scheduledTasks.dialog.project.chats')}</span>
    </span>
  );
  const scopes: ScheduledTaskScope[] = [
    ...(chatsAvailable ? [{ id: CHAT_DRAFT_PROJECT_ID, label: chatsLabel, searchTexts: [t('sessions.scheduledTasks.dialog.project.chats')] }] : []),
    ...projects.map((project) => ({ id: project.id, label: renderProjectLabel(project), searchTexts: [projectName(project), project.path] })),
  ];

  const openNewTaskEditor = () => {
    setEditorTask(null);
    editorOwnerRef.current = '';
    setEditorOpen(true);
  };

  const selectProject = (nextProjectID: string) => {
    pickedProjectRef.current = { projectID: nextProjectID, activeProjectID };
    selectProjectScope(nextProjectID);
    void reloadTasks(nextProjectID);
  };

  const tasksList = (
      <div className="min-h-[280px]">
      {loading ? (
        <div className="flex items-center gap-2 typography-meta text-muted-foreground">
          <Spinner className="h-4 w-4" /> {t('sessions.scheduledTasks.dialog.loading')}
        </div>
      ) : tasks.length === 0 ? (
        <div className="oc-tile rounded-lg p-4 typography-meta text-muted-foreground">
          {selectedProjectID ? t('sessions.scheduledTasks.dialog.empty.noTasks') : t('sessions.scheduledTasks.dialog.empty.selectProject')}
        </div>
      ) : (
        <div className="space-y-2.5">
          {tasks.map((task) => {
            const pendingAction = mutating?.taskID === task.id ? mutating.action : null;
            const isBusy = pendingAction !== null;
            const status = task.state?.lastStatus || 'idle';
            const meta: TaskStatusMeta = STATUS_META[status];
            const statusLabel = status === 'queued' ? t('sessions.scheduledTasks.dialog.status.queued')
              : status === 'sent' ? t('sessions.scheduledTasks.dialog.status.sent')
              : status === 'skipped' ? t('sessions.scheduledTasks.dialog.status.skipped')
              : status === 'failed' ? t('sessions.scheduledTasks.dialog.status.error')
              : status === 'cancelled' ? t('sessions.scheduledTasks.dialog.status.cancelled')
              : status === 'success'
              ? t('sessions.scheduledTasks.dialog.status.success')
              : t('sessions.scheduledTasks.dialog.status.error');
            const nextAt = task.state?.nextRunAt;
            const lastAt = task.state?.lastRunAt;

            return (
              <div
                key={task.id}
                className="oc-tile rounded-lg p-4"
              >
                <div className={cn('min-w-0', !task.enabled && 'opacity-60')}>
                  <div className="typography-ui-header truncate font-medium text-foreground">
                    {task.name}
                  </div>
                  <div className="typography-micro truncate text-muted-foreground">
                    {formatSchedule(task.schedule, t)}
                  </div>
                  <div className="typography-micro flex min-w-0 items-center gap-1 text-muted-foreground" title={task.execution.useDefaults ? undefined : `${task.execution.providerID ?? ''}/${task.execution.modelID ?? ''}`}>
                    <TaskModelLine task={task} />
                  </div>
                  {task.targetSessionId ? <TaskTargetLine sessionId={task.targetSessionId} /> : null}
                  {task.loopFile ? (
                    <div
                      className="typography-micro truncate text-muted-foreground"
                      title={task.loopFile}
                    >
                      {t('sessions.scheduledTasks.dialog.loopFile.note', { file: task.loopFile })}
                    </div>
                  ) : null}
                  <ScheduledTaskRunnerLine task={task} devices={accountDevices} />
                </div>

                <div className={cn('mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 typography-micro tabular-nums text-muted-foreground', !task.enabled && 'opacity-60')}>
                  <span className="inline-flex items-center gap-1.5">
                    <Icon name="timer" className="h-3.5 w-3.5" />
                    <span className="font-medium text-foreground">{t('sessions.scheduledTasks.dialog.nextRun.label')}</span>
                    {nextAt ? (
                      <>
                        <span className="text-foreground">{formatRelativeTime(nextAt, t)}</span>
                        <span className="text-muted-foreground/50">·</span>
                        <span>{formatClockTime(nextAt, timeFormatPreference)}</span>
                      </>
                    ) : (
                      <span>—</span>
                    )}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Icon name="history" className="h-3.5 w-3.5" />
                    <span className="font-medium text-foreground">{t('sessions.scheduledTasks.dialog.lastRun.label')}</span>
                    {status === 'running' ? (
                      <span
                        className="inline-flex items-center gap-1"
                        style={{ color: 'var(--status-warning)' }}
                      >
                        <Spinner className="h-3.5 w-3.5" />
                        {t('sessions.scheduledTasks.dialog.lastRun.runningNow')}
                      </span>
                    ) : lastAt || status === 'queued' ? (
                      <>
                        {meta.tone !== 'muted' ? (
                          <span
                            className="inline-flex items-center gap-1"
                            style={{ color: `var(--status-${meta.tone})` }}
                          >
                            <Icon name={meta.Icon} className="h-3.5 w-3.5" />
                            {statusLabel}
                          </span>
                        ) : status !== 'idle' ? (
                          <span>{statusLabel}</span>
                        ) : null}
                        {lastAt ? (
                          <>
                            <span className="text-muted-foreground/50">·</span>
                            <span>{formatRelativeTime(lastAt, t)}</span>
                          </>
                        ) : null}
                      </>
                    ) : (
                      <span>{t('sessions.scheduledTasks.dialog.lastRun.never')}</span>
                    )}
                  </span>
                  {task.state?.lastRunIsolated ? (
                    <span className="inline-flex items-center gap-1.5" title={task.state?.lastRunBranch || undefined}>
                      <Icon name="git-branch" className="h-3.5 w-3.5" />
                      {task.state?.lastRunBranch
                        ? t('sessions.scheduledTasks.dialog.lastRun.isolatedBranch', { branch: task.state.lastRunBranch })
                        : t('sessions.scheduledTasks.dialog.lastRun.isolated')}
                    </span>
                  ) : null}
                </div>

                {task.state?.lastError ? (
                  <ScheduledTaskNote message={task.state.lastError} tone={status === 'queued' ? 'warning' : status === 'skipped' ? 'muted' : 'error'} dimmed={!task.enabled} />
                ) : null}

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1">
                    <label
                      className={cn(
                        'inline-flex cursor-pointer items-center gap-2 typography-micro font-medium',
                        task.enabled ? 'text-foreground' : 'text-muted-foreground',
                        isBusy && 'cursor-not-allowed opacity-50',
                      )}
                    >
                      <Switch
                        checked={task.enabled}
                        onCheckedChange={(enabled) => void handleToggleEnabled(task, enabled)}
                        aria-label={task.enabled
                          ? t('sessions.scheduledTasks.dialog.taskToggle.pauseAria', { taskName: task.name })
                          : t('sessions.scheduledTasks.dialog.taskToggle.enableAria', { taskName: task.name })}
                        disabled={isBusy}
                      />
                      <StableLabel
                        value={t(task.enabled ? 'sessions.scheduledTasks.dialog.taskToggle.enabled' : 'sessions.scheduledTasks.dialog.taskToggle.paused')}
                        variants={[t('sessions.scheduledTasks.dialog.taskToggle.enabled'), t('sessions.scheduledTasks.dialog.taskToggle.paused')]}
                      />
                    </label>
                    {task.loopApproval ? <LoopApprovalMark reason={task.loopApproval} /> : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <RunHereButton task={task} devices={accountDevices} disabled={isBusy} onRunHere={() => void handleToggleEnabled(task, true)} />
                    {task.state?.lastSessionId ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openLastRunSession(task)}
                        aria-label={t('sessions.scheduledTasks.dialog.actions.openSessionAria', { taskName: task.name })}
                      >
                        <Icon name="chat-1" className="h-4 w-4" /> {t('sessions.scheduledTasks.dialog.actions.openSession')}
                      </Button>
                    ) : null}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void handleRunNow(task)}
                      disabled={isBusy}
                      aria-busy={pendingAction === 'run'}
                    >
                      <ButtonFeedback state={pendingAction === 'run' ? 'pending' : null}><Icon name="play" className="h-4 w-4" /> {t('sessions.scheduledTasks.dialog.actions.runNow')}</ButtonFeedback>
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleEditTask(task)}
                      disabled={isBusy}
                      aria-label={t('sessions.scheduledTasks.dialog.actions.editAria', { taskName: task.name })}
                    >
                      <Icon name="edit-2" className="h-4 w-4" /> {t('sessions.scheduledTasks.dialog.actions.edit')}
                    </Button>
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() => void handleDeleteTask(task)}
                      disabled={isBusy}
                      aria-busy={pendingAction === 'delete'}
                      aria-label={t('sessions.scheduledTasks.dialog.actions.deleteAria', { taskName: task.name })}
                    >
                      <ButtonFeedback state={pendingAction === 'delete' ? 'pending' : null}><Icon name="delete-bin" className="h-4 w-4" /></ButtonFeedback>
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
      </div>
  );

  const newTaskButton = (className?: string) => (
    <Button className={className} size={layout === 'page' ? 'sm' : 'default'} onClick={openNewTaskEditor} disabled={!selectedProjectID}>
      <Icon name="add" className="me-1 h-4 w-4" /> {t('sessions.scheduledTasks.dialog.actions.newTask')}
    </Button>
  );

  return (
    <>
      {layout === 'mobile' ? (
        <div className="flex h-full min-h-0 flex-col">
          <ScrollableOverlay outerClassName="min-h-0 flex-1" className="space-y-4 px-4 py-4" disableHorizontal>
            <p className="typography-meta text-muted-foreground">{t('sessions.scheduledTasks.dialog.description')}</p>
            <ScheduledTaskProjectSheetPicker layout="mobile" scopes={scopes} counts={counts} selectedID={selectedProjectID} onSelect={selectProject} />
            {tasksList}
          </ScrollableOverlay>
          <div
            className="shrink-0 border-t border-edge px-4 pt-2"
            style={{ paddingBottom: 'calc(0.5rem + var(--oc-safe-area-bottom, 0px))' }}
          >
            {newTaskButton('w-full')}
          </div>
        </div>
      ) : (
        <div className="@container absolute inset-0 z-10 flex flex-col bg-background">
          <div className="flex min-h-0 flex-1">
            <ScheduledTaskProjectColumn scopes={scopes} counts={counts} countsSettled={countsSettled} selectedID={selectedProjectID} onSelect={selectProject} />
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="flex flex-wrap items-center gap-2 px-6 pt-3">
                <ScheduledTaskProjectSheetPicker layout="page" scopes={scopes} counts={counts} selectedID={selectedProjectID} onSelect={selectProject} />
                {newTaskButton()}
              </div>
              <ScrollableOverlay outerClassName="min-h-0 flex-1 overlay-scrollbar-wrapper--no-gutter" className="px-6 py-4" disableHorizontal>
                <div className="mx-auto w-full max-w-3xl">
                  {tasksList}
                </div>
              </ScrollableOverlay>
            </div>
          </div>
        </div>
      )}

      <ScheduledTaskEditorDialog
        open={editorOpen}
        task={editorTask}
        projectId={editorOwnerRef.current || selectedProjectID}
        scopes={scopes}
        onOpenChange={setEditorOpen}
        onSave={handleSaveTask}
      />
      {confirmDialog}
      {sendAgainDialog}
    </>
  );
}

export function ScheduledTasksDialog() {
  const open = useUIStore((state) => state.isScheduledTasksDialogOpen);
  const setOpen = useUIStore((state) => state.setScheduledTasksDialogOpen);
  const leave = React.useCallback(() => setOpen(false), [setOpen]);
  return open ? <ScheduledTasksView layout="page" onLeave={leave} /> : null;
}
