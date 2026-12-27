import { cleanup, host, signal, View } from "nsh";

import { probe } from "../probe";
import { applyLocale, locale, showLocale, t } from "../../src/lib/i18n";
import { Icon } from "../../src/ui/icon";
import { Toaster } from "../../src/ui/sonner";
import { ScheduledTasksView, type ScheduledTasksHost } from "../../src/ui/scheduled-tasks-dialog";
import {
  scheduledTaskFixtureTasks,
  scheduledTaskLoadError,
  scheduledTaskProjects,
  scheduledTaskSession,
  scheduledTasksDialogStates,
  scheduledTasksTranslatedState,
} from "../../src/ui/scheduled-tasks-dialog.states";

function fixtureHost(): ScheduledTasksHost {
  const tasks = new Map(scheduledTaskProjects.map((project) => [project.id, scheduledTaskFixtureTasks(project.id)]));
  const remove = async (project: string, task: string) => {
    probe(`delete:${project}:${task}`)();
    tasks.set(project, (tasks.get(project) ?? []).filter(({ id }) => id !== task));
  };
  return {
    fetchScheduledTasks: async (project) => {
      if (project === "loading") return new Promise(() => {});
      if (project === "error") throw new Error(scheduledTaskLoadError);
      return tasks.get(project) ?? [];
    },
    upsertScheduledTask: async (project, task) => {
      probe(`save:${project}:${task.id}:${task.enabled}`)();
      tasks.set(project, (tasks.get(project) ?? []).map((item) => item.id === task.id ? { ...item, ...task } : item));
    },
    deleteScheduledTask: remove,
    deleteScheduledTaskLoopFile: remove,
    setLoopScheduledTaskEnabled: async (project, task, enabled) => {
      probe(`loop:${project}:${task}:${enabled}`)();
      tasks.set(project, (tasks.get(project) ?? []).map((item) => item.id === task ? { ...item, enabled, loopApproval: undefined } : item));
    },
    runScheduledTaskNow: (project, task) => {
      probe(`run:${project}:${task}`)();
      return new Promise(() => {});
    },
    busyOf: () => null,
    subscribeScheduledTaskRan: () => () => {},
    refreshSessions: async () => {},
    openSession: (session) => probe(`open:${session}`)(),
    openLoopFile: (project, file) => probe(`file:${project}:${file}`)(),
  };
}

function Cases({ translated = false }: { translated?: boolean }) {
  const states = translated ? [scheduledTasksTranslatedState]
    : scheduledTasksDialogStates.filter(({ layout }) => String(host.params.mobileOnly) !== "true" || layout === "mobile");
  const hosts = new Map(states.map(({ id }) => [id, fixtureHost()]));
  return (
    <View testID="fixture" class="items-start gap-4 p-4 bg-background">
      {states.map(({ id, layout, width, height, direction, project }) => (
        <View testID={`${id}-frame`} class="relative" style={{ width, height, direction }}>
          <ScheduledTasksView
            testID={id}
            layout={layout}
            projects={scheduledTaskProjects}
            initialProjectId={project}
            host={hosts.get(id)}
            onLeave={(reason) => probe(`leave:${reason}`)()}
            confirmDelete={async (message, name) => {
              probe(`confirm:${name}:${message}`)();
              return true;
            }}
            sessionTitle={(session) => session === scheduledTaskSession ? "Digest session" : undefined}
            renderProjectIcon={(entry, glyphClass) => <Icon name={entry.icon === "code" ? "code-box" : "folder"} class={entry.icon ? glyphClass : `${glyphClass} text-muted-foreground`} />}
            formatSchedule={(schedule) => schedule.kind === "weekly"
              ? t("sessions.scheduledTasks.dialog.schedule.weeklyWithTimezone", {
                days: `${t("sessions.scheduledTasks.dialog.schedule.weekdayShort.mon")}, ${t("sessions.scheduledTasks.dialog.schedule.weekdayShort.fri")}`,
                time: "12:30",
                timezone: "UTC",
              })
              : t("sessions.scheduledTasks.dialog.schedule.daily", { time: "09:00" })}
          />
        </View>
      ))}
      <Toaster />
    </View>
  );
}

export function ScheduledTasksDialogFixture() {
  return <Cases />;
}

export function ScheduledTasksDialogTranslatedFixture() {
  const previous = locale();
  const ready = signal(false);
  let active = true;
  void showLocale("ar").then((loaded) => { if (active) ready.set(loaded); });
  cleanup(() => {
    active = false;
    applyLocale(previous);
  });
  return () => ready() ? <Cases translated /> : null;
}

export function ScheduledTasksDialogNoScopesFixture() {
  const id = "scheduled-tasks-dialog-no-scopes";
  return (
    <View testID={`${id}-frame`} class="relative h-[380px] w-[360px]">
      <ScheduledTasksView testID={id} layout="mobile" projects={[]} chatsAvailable={false} onLeave={() => {}} />
    </View>
  );
}
