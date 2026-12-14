import { useLayoutEffect, useRef, useState } from "react";
import { Popover } from "@base-ui/react/popover";

import { DirectoryActionIndicator } from "@/components/session/sidebar/sessions/DirectoryActionIndicator";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useTerminalStore } from "@/stores/useTerminalStore";

import {
  directoryActionIndicatorFixture as fixture,
  directoryActionIndicatorPhases as phases,
} from "../../../src/ui/directory-action-indicator.states";
import { Tagger } from "./tag";

const { project, worktree } = fixture.directories;
type Scope = keyof typeof fixture.directories;
type Phase = (typeof phases)[number]["id"];

function tagIndicatorParts(root: HTMLElement) {
  for (const [scope, entry] of Object.entries(fixture.directories)) {
    const slot = root.querySelector(`[data-directory-action-scope="${scope}"]`);
    slot?.querySelector(`[data-action-directory="${entry.key}"]`)?.setAttribute("data-testid", entry.markId);
    slot?.querySelector('[data-slot="tooltip-content"][data-open]')?.setAttribute("data-testid", entry.popupId);
  }
}

function IndicatorSlot({ scope }: { scope: Scope }) {
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);

  return (
    <div ref={setSlot} data-directory-action-scope={scope}>
      <Popover.Root>
        <Popover.Portal keepMounted container={slot} style={{ display: "flex" }}>
          <DirectoryActionIndicator directory={fixture.directories[scope].directory} />
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}

export function DirectoryActionIndicatorFixture() {
  const frame = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = frame.current;
    if (!element) return;

    const store = useTerminalStore.getState();
    const removeRecords = () => {
      store.removeDirectory(project.key);
      store.removeDirectory(worktree.key);
    };

    removeRecords();
    const projectTab = store.createTab(project.key);
    const apply = {
      interactive: () => store.setTabSessionId(project.key, projectTab, "reference-interactive"),
      starting: () => {
        store.allocateActionExecution(project.key, projectTab, "dev");
      },
      running: () => store.setTabSessionId(project.key, projectTab, "reference-project-action", { mode: "command" }),
      output: () => store.appendToBuffer(project.key, projectTab, "output\n", 0),
      "worktree-running": () => {
        const tab = store.createTab(worktree.key);
        store.allocateActionExecution(worktree.key, tab, "dev");
        store.setTabSessionId(worktree.key, tab, "reference-worktree-action", { mode: "command" });
      },
      stopping: () => store.setTabLifecycle(project.key, projectTab, "stopping"),
      exited: () => store.setTabSessionId(project.key, projectTab, null),
    } satisfies Record<Phase, () => void>;

    let next = 0;
    const advance = (phase: Phase) => {
      const end = phases.findIndex((entry) => entry.id === phase);
      for (; next <= end; next += 1) {
        const { id } = phases[next];
        apply[id]();
        element.dataset.phase = id;
      }
    };
    const onPhase = (event: Event) => {
      if (!(event instanceof CustomEvent)) return;
      const selected = phases.find(({ id }) => id === event.detail);
      if (selected) advance(selected.id);
    };
    const onPageHide = (event: PageTransitionEvent) => {
      if (!event.persisted) removeRecords();
    };

    const requested = new URLSearchParams(location.search).get("phase");
    advance(phases.find(({ id }) => id === requested)?.id ?? fixture.initialPhase);
    element.addEventListener(fixture.phaseEvent, onPhase);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      element.removeEventListener(fixture.phaseEvent, onPhase);
      window.removeEventListener("pagehide", onPageHide);
      removeRecords();
    };
  }, []);

  return (
    <I18nProvider>
      <TooltipProvider delay={400} closeDelay={0} timeout={300}>
        <Tagger apply={tagIndicatorParts} />
        <div
          ref={frame}
          data-testid={fixture.id}
          style={{
            display: "grid",
            gridTemplateColumns: `repeat(2, ${fixture.slotSize}px)`,
            gridAutoRows: fixture.slotSize,
            gap: fixture.gap,
            paddingBlock: fixture.paddingBlock,
            paddingInline: fixture.paddingInline,
          }}
        >
          <IndicatorSlot scope="project" />
          <IndicatorSlot scope="worktree" />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
