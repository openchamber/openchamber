import { host, signal, Text, View } from "nsh";

import { Header } from "../../src/ui/header";
import type { HeaderSurface } from "../../src/ui/header";
import { HEADER_DIRECTORY, HEADER_PROJECT, HEADER_SESSION, HEADER_TITLE, headerModes, headerStates } from "../../src/ui/header.states";
import type { HeaderMode } from "../../src/ui/header.states";
import { probe } from "../probe";

export function HeaderFixture() {
  const mode = signal<HeaderMode>("chat");
  const title = signal(HEADER_TITLE);
  const surface = (): HeaderSurface | null => {
    const value = mode();
    switch (value) {
      case "archive":
      case "catalog":
      case "scheduled":
      case "usage":
      case "source-board":
      case "overview":
        return { kind: value };
      case "worktrees":
        return { kind: value, project: HEADER_PROJECT.label };
      default:
        return null;
    }
  };
  return (
    <View testID="fixture" class="self-start w-full items-start gap-3 bg-background p-4 text-foreground">
      <View class="flex-row flex-wrap gap-2">
        {headerModes.map((item) => (
          <View testID={`header-mode-${item}`} role="button" onPress={() => mode.set(item)}><Text>{item}</Text></View>
        ))}
      </View>
      {headerStates.filter(({ id }) => !host.params.only || host.params.only === id).map(({ id, width, direction }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <Header
            testID={id}
            sidebarOpen={mode() !== "sidebar-closed"}
            sessionTabsEnabled={mode() === "tabs"}
            currentSessionId={mode() === "draft" ? null : HEADER_SESSION}
            currentSession={{ title: title(), directory: HEADER_DIRECTORY }}
            sessionById={(session) => session === HEADER_SESSION ? { title: title(), directory: HEADER_DIRECTORY } : null}
            isNewSessionDraftOpen={mode() === "draft"}
            activeProject={HEADER_PROJECT}
            openDirectory={HEADER_DIRECTORY}
            activeSurface={surface()}
            closeSurface={() => { mode.set("chat"); probe(`${id}:back`)(); }}
            workStatus={{
              visible: mode() === "work-inline" || mode() === "work-overlay-open",
              enabled: mode().startsWith("work-"), fits: !mode().startsWith("work-overlay"), overlayOpen: mode() === "work-overlay-open",
            }}
            setWorkStatusEnabled={(enabled) => { probe(`${id}:work-enabled:${enabled}`)(); mode.set(enabled ? "work-inline" : "chat"); }}
            setWorkStatusOverlayOpen={(open) => { probe(`${id}:work-overlay:${open}`)(); mode.set(open ? "work-overlay-open" : "work-overlay"); }}
            renameShortcut={host.params.only ? "alt+shift+r" : undefined}
            archiveShortcut={host.params.only ? "alt+shift+a" : undefined}
            renameSession={async (session, value) => { title.set(value); probe(`${id}:rename:${session}:${value}`)(); }}
            archiveSessionTree={async (session) => { probe(`${id}:archive:${session}`)(); return { ok: true }; }}
            deleteSessionTree={async (session) => { probe(`${id}:delete:${session}`)(); return { ok: true }; }}
          />
        </View>
      ))}
    </View>
  );
}
