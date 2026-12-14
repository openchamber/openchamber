import { useEffect, useState } from "react";

import { stopForegroundShell } from "@/components/chat/message/parts/foregroundShellStop";
import { ShellToolPartContent } from "@/components/chat/message/parts/toolRow/ShellToolPartContent";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { applyBackgroundShellEvents, resetBackgroundShells, useBackgroundShellsStore } from "@/sync/background-shells";

import { shellFixtureDirectory, shellFixturePart, shellFixtureTracked, shellFixtureOutput, shellToolPartContentStates } from "../../../src/ui/shell-tool-part-content.states";
import type { ShellToolFixtureState } from "../../../src/ui/shell-tool-part-content.states";
import { Tag, Tagger } from "./tag";

function ShellCase({ state }: { state: ShellToolFixtureState }) {
  const { id, phase, width, direction } = state;
  const { t } = useI18n();
  const [part, setPart] = useState(() => shellFixturePart(state));
  const [expanded, setExpanded] = useState(state.expanded);
  const running = shellFixtureTracked(state);
  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ width }}>
      <Tagger apply={(root) => {
        const frame = root.querySelector(`[data-testid="${id}-frame"]`);
        const controls = [...(frame?.querySelectorAll("button") ?? [])];
        controls.find((button) => button.getAttribute("aria-label") === t("chat.toolPart.background.stop"))?.setAttribute("data-testid", `${id}-stop`);
        frame?.querySelector('[role="button"][tabindex="0"]')?.setAttribute("data-testid", `${id}-header`);
      }} />
      <Tag id={id}>
        <ShellToolPartContent part={part} isExpanded={expanded} onToggle={() => setExpanded(!expanded)} isMobile={false} alwaysShowActions animateTailText={false} />
      </Tag>
      {phase === "running" || phase === "stop-fails" ? (
        <Button data-testid={`${id}-settle`} size="xs" variant="ghost" onClick={() => {
          if (!running) return;
          applyBackgroundShellEvents(running.directory, [{
            type: "message.tool.transition",
            properties: {
              sessionID: part.sessionID, messageID: part.messageID, partID: part.id,
              transition: { kind: "success", output: "", metadata: { shellID: running.id, status: "running" }, executed: true, end: 2 },
            },
          }]);
        }}>Finish command update</Button>
      ) : null}
      {phase === "running" ? (
        <Button data-testid={`${id}-complete`} size="xs" variant="ghost" onClick={() => setPart(shellFixturePart({ ...state, phase: "completed" }))}>Complete command</Button>
      ) : null}
    </div>
  );
}

export function ShellToolPartContentFixture() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const { currentDirectory } = useDirectoryStore.getState();
    const { readShellOutput, backgroundSessionWork, stopBackgroundShells } = opencodeClient;
    opencodeClient.readShellOutput = async (_id, _directory, cursor) => ({
      output: cursor === undefined ? shellFixtureOutput : "", cursor: shellFixtureOutput.length, skipped: false,
    });
    opencodeClient.backgroundSessionWork = async (sessionID) => {
      if (sessionID.endsWith("-move-fails")) throw new Error("offline");
    };
    opencodeClient.stopBackgroundShells = async ({ sessionID }) => {
      if (sessionID.endsWith("-stop-fails")) throw new Error("offline");
    };
    useDirectoryStore.setState({ currentDirectory: shellFixtureDirectory });
    const tracked = shellToolPartContentStates.flatMap((state) => {
      const shell = shellFixtureTracked(state);
      return shell ? [shell] : [];
    });
    useBackgroundShellsStore.setState({ byId: new Map(tracked.map((shell) => [shell.id, shell])) });
    const pending = tracked.find((shell) => shell.id.endsWith("-stopping"));
    if (pending) void stopForegroundShell({
      sessionID: pending.sessionID, sessionDirectory: shellFixtureDirectory,
      shell: { shellID: pending.id, shellDirectory: pending.directory, command: pending.command },
    }).catch(() => {});
    setReady(true);
    return () => {
      resetBackgroundShells();
      useDirectoryStore.setState({ currentDirectory });
      Object.assign(opencodeClient, { readShellOutput, backgroundSessionWork, stopBackgroundShells });
    };
  }, []);
  return (
    <I18nProvider>
      <ThemeSystemProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {ready ? shellToolPartContentStates.map((state) => <ShellCase key={state.id} state={state} />) : null}
          <Toaster />
        </div>
      </ThemeSystemProvider>
    </I18nProvider>
  );
}
