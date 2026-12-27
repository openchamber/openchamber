import { formatSchedule } from "@/components/session/scheduledTaskSchedule";
import { useAccountDevices } from "@/components/session/scheduledTaskDevice";
import { useProjectsInSidebarOrder } from "@/components/session/sidebar/list/useProjectsInSidebarOrder";
import { useThemeSystem } from "@/contexts/useThemeSystem";
import { useAgentColors } from "@/hooks/useAgentColors";
import { CHAT_DRAFT_PROJECT_ID } from "@/lib/chatDirectories";
import { isVSCodeRuntime } from "@/lib/desktop";
import { formatTimeForPreference } from "@/lib/timeFormat";
import { formatDirectoryName } from "@/lib/utils";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";

import { translate } from "../../lib/i18n";
import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { ProjectIcon } from "../../ui/draft-project-label";
import { ScheduledTasksView } from "../../ui/scheduled-tasks-dialog";
import type { ScheduledTasksViewProps } from "../../ui/scheduled-tasks-dialog";
import { themeColor } from "../../state/agent-color";
import { createScheduledTasksHost } from "./scheduled-tasks-host";
import { taskEditorSources } from "./task-editor-sources";

export function LiveScheduledTasksView(props: Pick<ScheduledTasksViewProps, "layout" | "onLeave" | "testID">) {
  const { host, tasks } = createScheduledTasksHost();
  const stored = select(useProjectsStore, (state) => state.projects);
  const preferred = select(useProjectsStore, (state) => (state.getActiveProject() ?? state.projects[0])?.id ?? "");
  const home = select(useDirectoryStore, (state) => state.homeDirectory);
  const timeFormat = select(useUIStore, (state) => state.timeFormatPreference);
  const projects = useHook(() => useProjectsInSidebarOrder(stored()));
  const devices = useHook(() => useAccountDevices(tasks()));
  const colors = useHook(() => {
    const { currentTheme } = useThemeSystem();
    const colorOf = useAgentColors();
    return (name: string) => themeColor(colorOf(name).color, currentTheme);
  });
  return (
    <ScheduledTasksView
      testID={props.testID}
      layout={props.layout}
      onLeave={props.onLeave}
      host={host}
      projects={[...projects()]}
      initialProjectId={preferred()}
      chatsAvailable={!isVSCodeRuntime()}
      chatsProjectId={CHAT_DRAFT_PROJECT_ID}
      accountDevices={devices()}
      formatSchedule={(schedule) => formatSchedule(schedule, translate)}
      formatClockTime={(value) => formatTimeForPreference(value, timeFormat())}
      formatDirectoryName={(path) => formatDirectoryName(path, home() || undefined)}
      renderProjectIcon={(project, glyphClass) => <ProjectIcon project={project} glyphClass={glyphClass} />}
      agentColor={(name) => colors()(name)}
      editor={taskEditorSources}
    />
  );
}

export function ScheduledTasksPage() {
  return <LiveScheduledTasksView layout="page" testID="scheduled-tasks" onLeave={() => useUIStore.getState().setScheduledTasksDialogOpen(false)} />;
}
