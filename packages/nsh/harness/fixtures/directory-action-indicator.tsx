import { cleanup, host, keymap, Storage, View, type Accessor } from "nsh";

import { snapshot, type ReadableStore } from "../../src/state/bind";
import { directoryAction } from "../../src/chat/contracts/directory-action";
import { useTerminalStore } from "@/stores/useTerminalStore";
import { DirectoryActionIndicator } from "../../src/ui/directory-action-indicator";
import {
  directoryActionIndicatorFixture as fixture,
  directoryActionIndicatorPhases as phases,
} from "../../src/ui/directory-action-indicator.states";

const { project, worktree } = fixture.directories;
type Phase = (typeof phases)[number]["id"];

type TerminalRecords = {
  createTab(directory: string): string;
  allocateActionExecution(directory: string, tab: string, action: string): string | null;
  setTabSessionId(directory: string, tab: string, id: string | null, options?: { mode: "command" }): void;
  setTabLifecycle(directory: string, tab: string, lifecycle: "stopping"): void;
  appendToBuffer(directory: string, tab: string, output: string, sequence: number): void;
  getBuffer(directory: string, tab: string): { lastSequence: number };
  removeDirectory(directory: string): void;
};

type Props = {
  directoryAction(directory: string): { directory: string; active: Accessor<boolean> };
  terminal: ReadableStore<TerminalRecords>;
};

export function DirectoryActionIndicatorFixture() {
  const props: Props = { directoryAction, terminal: useTerminalStore };
  const scale = host.params.scale === "500";
  let projectTab = "";
  let next = 0;
  let reads = 0;

  const removeRecords = () => {
    const records = snapshot(props.terminal);
    records.removeDirectory(project.key);
    records.removeDirectory(worktree.key);
  };
  cleanup(removeRecords);

  const apply = {
    interactive: (records) => {
      projectTab = records.createTab(project.key);
      records.setTabSessionId(project.key, projectTab, "reference-interactive");
    },
    starting: (records) => {
      records.allocateActionExecution(project.key, projectTab, "dev");
    },
    running: (records) => {
      records.setTabSessionId(project.key, projectTab, "reference-project-action", { mode: "command" });
    },
    output: (records) => {
      const count = scale ? 1000 : 1;
      for (let sequence = 0; sequence < count; sequence += 1) {
        records.appendToBuffer(project.key, projectTab, "output\n", sequence);
      }
    },
    "worktree-running": (records) => {
      const tab = records.createTab(worktree.key);
      records.allocateActionExecution(worktree.key, tab, "dev");
      records.setTabSessionId(worktree.key, tab, "reference-worktree-action", { mode: "command" });
    },
    stopping: (records) => records.setTabLifecycle(project.key, projectTab, "stopping"),
    exited: (records) => records.setTabSessionId(project.key, projectTab, null),
  } satisfies Record<Phase, (records: TerminalRecords) => void>;;

  const advance = () => {
    const phase = phases[next];
    if (!phase) return;
    apply[phase.id](snapshot(props.terminal));
    next += 1;
  };

  const initialize = () => {
    removeRecords();
    const requested = phases.find(({ id }) => id === host.params.phase)?.id ?? fixture.initialPhase;
    const end = phases.findIndex(({ id }) => id === requested);
    while (next <= end) advance();
  };
  initialize();
  cleanup(keymap.bind("f8", advance, { when: "always" }));

  if (scale) {
    const measure = `${fixture.phaseEvent}:measure`;
    let requests = 0;
    cleanup(keymap.bind("f9", () => {
      const buffer = snapshot(props.terminal).getBuffer(project.key, projectTab);
      const key = `${measure}:${++requests}`;
      void Storage.setItem(key, JSON.stringify({ reads, sequence: buffer.lastSequence }));
    }, { when: "always" }));

    return (
      <View class="w-[700px] flex-row flex-wrap">
        {Array.from({ length: 500 }, () => {
          const action = props.directoryAction(project.directory);
          const active = () => {
            reads += 1;
            return action.active();
          };
          return <DirectoryActionIndicator directory={project.directory} action={{ directory: action.directory, active }} testID={project.markId} />;
        })}
      </View>
    );
  }

  return (
    <View testID="fixture" class="self-start bg-background antialiased">
      <View
        testID={fixture.id}
        class="flex-row"
        style={{ gap: fixture.gap, paddingVertical: fixture.paddingBlock, paddingHorizontal: fixture.paddingInline }}
      >
        {[project, worktree].map((entry) => {
          const action = props.directoryAction(entry.directory);
          return (
            <View style={{ width: fixture.slotSize, height: fixture.slotSize }}>
              <DirectoryActionIndicator directory={entry.directory} action={action} testID={entry.markId} tooltipTestID={entry.popupId} />
            </View>
          );
        })}
      </View>
    </View>
  );
}
