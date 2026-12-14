import { useLayoutEffect, useState } from "react";

import { MemorySection } from "@/components/session/project-context/MemorySection";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useAgentMemoryStore } from "@/stores/useAgentMemoryStore";
import { useUIStore } from "@/stores/useUIStore";

import {
  MEMORY_PROJECT,
  MEMORY_VIEWED_AT,
  memoryGlobalEntries,
  memoryProjectDream,
  memoryProjectEntries,
  memorySectionStates,
} from "../../../src/ui/memory-section.states";
import type { MemorySectionState } from "../../../src/ui/memory-section.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const tagAll = (fixture: HTMLElement) => {
  for (const { id } of memorySectionStates) {
    const frame = fixture.querySelector(`[data-testid="${id}-frame"]`);
    const group = frame?.querySelector('[role="group"]');
    const list = group?.parentElement?.parentElement;
    list?.setAttribute("data-testid", id);
    group?.querySelectorAll("button").forEach((button, index) => button.setAttribute("data-testid", `${id}-scope-${index === 0 ? "project" : "global"}`));
    frame?.querySelectorAll("li").forEach((card) => {
      const entry = [...memoryProjectEntries, ...memoryGlobalEntries].find((candidate) => card.textContent?.includes(candidate.title));
      if (entry) card.setAttribute("data-testid", `${id}-card-${entry.id}`);
    });
  }
};

function MemoryFrame({ state }: { state: MemorySectionState }) {
  const [open, setOpen] = useState(state.props.openMemoryId);
  return <MemorySection {...state.props} openMemoryId={open} onOpenMemory={setOpen} />;
}

export function MemorySectionFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    useUIStore.setState({ agentMemoryViewedAt: { [`project:${MEMORY_PROJECT}`]: MEMORY_VIEWED_AT, global: MEMORY_VIEWED_AT } });
    useAgentMemoryStore.setState({
      global: memoryGlobalEntries,
      project: memoryProjectEntries,
      projectPath: MEMORY_PROJECT,
      loaded: true,
      loading: false,
      globalFailed: false,
      projectFailed: false,
      error: null,
      dream: { global: null, project: memoryProjectDream },
    });
    setReady(true);
  }, []);
  if (!ready) return null;
  return (
    <I18nProvider>
      <TooltipProvider>
        <PortalsInFixture />
        <Tagger apply={tagAll} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {memorySectionStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, height: state.height }}>
              <MemoryFrame state={state} />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
