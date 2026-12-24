import { signal } from "nsh";

import { subscribeOpenchamberEvents } from "@/lib/openchamberEvents";
import { openSessionFromRoute } from "@/lib/router/openSessionFromRoute";
import {
  deleteScheduledTask,
  deleteScheduledTaskLoopFile,
  fetchScheduledTasks,
  runScheduledTaskNow,
  ScheduledTaskBusyError,
  setLoopScheduledTaskEnabled,
  upsertScheduledTask,
  type ScheduledTask,
} from "@/lib/scheduledTasksApi";
import { useFilesViewTabsStore } from "@/stores/useFilesViewTabsStore";
import { refreshGlobalSessions, useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";

import type { ScheduledTasksHost } from "../../ui/scheduled-tasks-dialog";

const openSession = (sessionId: string) => {
  void openSessionFromRoute(sessionId);
  if (useGlobalSessionsStore.getState().entityById.has(sessionId)) return;
  void refreshGlobalSessions().then(() => openSessionFromRoute(sessionId));
};

const openLoopFile = (projectPath: string, file: string) => {
  useFilesViewTabsStore.getState().setSelectedPath(projectPath, file, { allowOutsideRoot: true });
  useUIStore.getState().openContextFile(projectPath, file);
};

export function createScheduledTasksHost() {
  const tasks = signal<readonly ScheduledTask[]>([]);
  const host: ScheduledTasksHost = {
    fetchScheduledTasks: async (projectId) => {
      const loaded = await fetchScheduledTasks(projectId);
      tasks.set(loaded);
      return loaded;
    },
    upsertScheduledTask: async (projectId, task) => { await upsertScheduledTask(projectId, task); },
    deleteScheduledTask: async (projectId, taskId) => { await deleteScheduledTask(projectId, taskId); },
    deleteScheduledTaskLoopFile,
    setLoopScheduledTaskEnabled,
    runScheduledTaskNow,
    busyOf: (error) => (error instanceof ScheduledTaskBusyError ? error.busy : null),
    subscribeScheduledTaskRan: (listener) => subscribeOpenchamberEvents((event) => {
      if (event.type === "scheduled-task-ran") listener(event.projectId);
    }),
    refreshSessions: async () => { await refreshGlobalSessions(); },
    openSession,
    openLoopFile,
  };
  return { host, tasks };
}
