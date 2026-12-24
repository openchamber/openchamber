import { signal, View } from "nsh";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { label, showLocale } from "../../src/lib/i18n";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { bridgeRuntimeAPIs } from "../../src/state/runtime-apis-bridge";
import { bridgeSync } from "../../src/state/sync-bridge";
import { Button } from "../../src/ui/button";
import { Composer } from "../../src/ui/composer/Composer";
import { ElectronMiniChatApp } from "../../src/ui/electron-mini-chat-app";
import { miniConfigs, miniDirectory, miniId, miniModes, miniSession } from "../../src/ui/electron-mini-chat-app.states";
import type { MiniMode } from "../../src/ui/electron-mini-chat-app.states";
import { probe } from "../probe";

export function ElectronMiniChatAppFixture() {
  const mode = signal<MiniMode>("session");
  const busy = signal(true);
  const narrow = signal(false);
  bridgeI18n();
  const apis = bridgeRuntimeAPIs();
  const row = {
    id: miniId, title: miniSession.title, updated: 1, directory: miniDirectory, projectId: "mini-project",
    parentId: null, created: 1, idle: null, viewed: null, archived: null, agent: null, cost: 0,
  };
  bridgeSync({
    directory: () => miniConfigs[mode()].directory ?? "",
    sessions: () => ({ entries: [{ directory: miniDirectory, items: [{ ...row, busy: busy() }] }] }),
    live: () => ({ loaded: true, items: [{ ...row, busy: busy() }] }),
    load: async () => {},
  });
  const previous = useSessionUIStore.getState();
  return (
    <View testID="fixture" class="items-start gap-3 bg-background p-4 text-foreground">
      <View class="max-w-[610px] flex-row flex-wrap gap-2">
        {miniModes.map((next) => <Button testID={`mini-${next}`} label={next} onPress={() => mode.set(next)} />)}
        <Button testID="mini-busy" label="Toggle running state" onPress={() => busy.set(!busy())} />
        <Button testID="mini-rtl" label={label("he")} onPress={() => { narrow.set(true); void showLocale("he"); }} />
      </View>
      <View style={{ width: narrow() ? 310 : 610, height: 560, direction: narrow() ? "rtl" : "ltr" }}>
        <ElectronMiniChatApp testID="electron-mini-chat-app" apis={apis} config={miniConfigs[mode()]}
          sessionUnavailable={mode() === "missing"}
          mountHostEffects={(config) => {
            useSessionUIStore.setState({
              currentSessionId: config.sessionId === miniId ? miniId : null,
              currentSessionDirectory: config.directory,
              newSessionDraft: { ...previous.newSessionDraft, open: config.mode === "draft", target: config.projectId ? "project" : "chat",
                selectedProjectId: config.projectId, directoryOverride: config.directory },
            });
            return () => useSessionUIStore.setState(previous);
          }}
          resolveComposerTarget={() => ({ sessionId: useSessionUIStore.getState().currentSessionId, working: busy() })}
          renderComposer={({ onEscape, onBlur }) => (
            <Composer testID="mini-composer" onEscape={onEscape} onFocusChange={(focused) => { if (!focused) onBlur(); }} />
          )}
          interrupt={(id, options) => { probe(`interrupt:${id}:${JSON.stringify(options)}`)(); busy.set(false); }}
        />
      </View>
    </View>
  );
}
