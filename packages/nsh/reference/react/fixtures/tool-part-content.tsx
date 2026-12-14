import { useLayoutEffect, useState } from "react";

import { ToolPartContent } from "@/components/chat/message/parts/toolRow/ToolPartContent";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { useGuestsStore } from "@/lib/guests/store";
import { useI18n, useI18nStore } from "@/lib/i18n";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useUIStore } from "@/stores/useUIStore";

import { createWebAPIs } from "../../../../web/src/api/index";
import { toolFixtureDirectory, toolFixtureGuest, toolRowParts, toolRowStates } from "../../../src/ui/tool-part-content.states";
import { LogoProviders } from "./openchamber-logo";
import { PortalsInFixture } from "./portals";
import { Tag, Tagger } from "./tag";

const apis = createWebAPIs();
const withEditor = { ...apis, editor: { openFile: async () => {}, openDiff: async () => {} } };

function Sample({ sample }: { sample: (typeof toolRowStates)[number] }) {
  const { t } = useI18n();
  const { id, key, width, dir } = sample;
  const [expanded, setExpanded] = useState(false);
  const [stopped, setStopped] = useState(false);
  const part = toolRowParts[key === "background" && stopped ? "stopped" : key];
  return (
    <div data-testid={`${id}-frame`} dir={dir} style={{ width }}>
      <RuntimeAPIContext.Provider value={["edit", "write", "patch"].includes(key) ? withEditor : apis}>
        <Tag id={id}>
          <ToolPartContent part={part} isExpanded={expanded} isMobile={key === "read"} animateTailText={false}
            onToggle={() => setExpanded((previous) => !previous)}
            failureReason={key === "error" ? "Could not read the input" : undefined}
            header={key === "background" && !stopped ? {
              label: "background", durationUnknown: true, stop: {
                ariaLabel: t("chat.backgroundShells.stopAria", { command: "printf" }),
                onStop: () => setStopped(true),
              },
            } : key === "stopped" || stopped ? { label: "stopped" } : undefined}
            subagentSessionId={key === "task" ? "fixture-subtask" : undefined}
          />
        </Tag>
      </RuntimeAPIContext.Provider>
    </div>
  );
}

function Samples() {
  const { label, t } = useI18n();
  return (
    <TooltipProvider>
      <PortalsInFixture />
      <Tagger apply={(root) => {
        for (const { id, key } of toolRowStates) {
          const row = root.querySelector(`[data-testid="${id}"]`);
          const header = row?.querySelector('[role="button"]');
          header?.setAttribute("data-testid", `${id}-header`);
          if (key !== "patch") header?.firstElementChild?.firstElementChild?.setAttribute("data-testid", `${id}-toggle`);
          const buttons = [...header?.querySelectorAll("button") ?? []];
          const named = (name: string, suffix: string) => buttons.find((button) => button.getAttribute("aria-label") === name)
            ?.setAttribute("data-testid", `${id}-${suffix}`);
          named(t("chat.toolPart.openFile"), "quick-open");
          named(t("chat.backgroundShells.stopAria", { command: "printf" }), "stop");
          if (key === "patch") named(`${t("chat.toolPart.openFileDiff")}: src/added.ts`, "patch-file-0");
        }
      }} />
      <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground">
        <div className="flex gap-2">
          <button type="button" data-testid="tool-locale" onClick={() => void useI18nStore.getState().setLocale("he")}>{label("he")}</button>
          <button type="button" data-testid="tool-icons"
            onClick={() => useUIStore.setState((state) => ({ showToolFileIcons: !state.showToolFileIcons }))}>Toggle file icons</button>
        </div>
        {toolRowStates.map((sample) => <Sample key={sample.id} sample={sample} />)}
      </div>
    </TooltipProvider>
  );
}

export function ToolPartContentFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const guests = useGuestsStore.getState();
    const { currentDirectory } = useDirectoryStore.getState();
    const { showToolFileIcons } = useUIStore.getState();
    useGuestsStore.setState({ guests: [toolFixtureGuest], status: "ready" });
    useDirectoryStore.setState({ currentDirectory: toolFixtureDirectory });
    useUIStore.setState({ showToolFileIcons: true });
    setReady(true);
    return () => {
      useGuestsStore.setState(guests);
      useDirectoryStore.setState({ currentDirectory });
      useUIStore.setState({ showToolFileIcons });
    };
  }, []);
  return ready ? <LogoProviders><Samples /></LogoProviders> : null;
}
