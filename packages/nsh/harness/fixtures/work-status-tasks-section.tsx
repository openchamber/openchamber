import { cleanup, host, signal, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { locale, showLocale } from "../../src/lib/i18n";
import { WorkStatusPresence } from "../../src/ui/work-status-presence";
import { WorkStatusTasksSection } from "../../src/ui/work-status-tasks-section";
import { taskFrames } from "../../src/ui/work-status-tasks-section.states";
import { probe } from "../probe";

export function WorkStatusTasksSectionFixture() {
  const states = taskFrames(String(host.params.state ?? ""));
  const previousExpansion = useUIStore.getState().workStatusExpandedSections;
  useUIStore.setState({ workStatusExpandedSections: states[0]?.props.expanded === false ? { tasks: false } : {} });
  cleanup(() => useUIStore.setState({ workStatusExpandedSections: previousExpansion }));
  cleanup(useUIStore.subscribe((next, previous) => {
    const now = next.workStatusExpandedSections.tasks;
    if (now === undefined || now === previous.workStatusExpandedSections.tasks) return;
    for (const { id } of states) probe(`expand:${id}:${now}`)();
  }));
  const removed = signal(false);
  const cleared = signal(false);
  const arabic = host.params.locale === "ar";
  if (arabic) void showLocale("ar");
  host.on("work-status-tasks-section:clear", () => cleared.set(true));
  host.on("work-status-tasks-section:restore", () => cleared.set(false));
  host.on("work-status-tasks-section:unmount", () => removed.set(true));

  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased">
      <If when={!arabic || locale() === "ar"}>
        {([0, 1] as const).map((column) => {
          const cells = states.filter((state) => state.column === column);
          if (cells.length === 0) return null;
          return (
            <View class="items-start gap-3">
              {cells.map(({ id, width, direction, props }) => (
                <View testID={`${id}-frame`} style={{ width, direction }}>
                  <If when={!removed()}>
                    <WorkStatusPresence.Provider value={(section, present) => probe(`presence:${id}:${section}:${present}`)()}><WorkStatusTasksSection
                      {...props}
                      testID={id}
                      todos={cleared() ? [] : props.todos}
                    /></WorkStatusPresence.Provider>
                  </If>
                </View>
              ))}
            </View>
          );
        })}
      </If>
    </View>
  );
}
