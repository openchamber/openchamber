import { cleanup, host, keymap, signal, View } from "nsh";
import { Input } from "nsh/base";
import type { ServerUnavailability } from "@/lib/serverAvailability";

import { showLocale } from "../../src/lib/i18n";
import { ServerUnavailableScreen } from "../../src/ui/server-unavailable-screen";
import { serverUnavailableState } from "../../src/ui/server-unavailable-screen.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

export function ServerUnavailableScreenFixture() {
  const state = serverUnavailableState(String(host.params.state ?? ""));
  const unavailable = signal<ServerUnavailability | null>(state.unavailable);
  const ready = signal(!state.locale);
  const checking = signal(state.checking ?? false);
  const draft = signal("Unsent reply");
  const serverList = signal(false);
  if (state.locale) void showLocale(state.locale).then(() => ready.set(true));
  if (state.warm) cleanup(keymap.bind("mod+shift+u", () => unavailable.set("opencode"), { when: "always" }));
  const check = async () => {
    checking.set(true);
    probe("check:current-runtime")();
    unavailable.set(null);
    checking.set(false);
  };
  return (
    <View testID="fixture" class="relative self-start bg-background text-foreground" style={{ width: state.width ?? 650, height: 550, direction: state.direction ?? "ltr" }}>
      <Input testID="draft" multiline value={draft()} onChange={({ value }) => draft.set(value)} class="min-h-16 w-full" />
      {serverList() ? <View testID="server-list" class="h-px w-full" /> : null}
      {ready() ? (
        <ServerUnavailableScreen
          testID="unavailable"
          apis={{ settings: { restartOpenCode: async () => { probe("restart:vscode")(); return { restarted: true }; } } }}
          unavailable={unavailable()}
          warm={state.warm}
          warmOnly={state.warmOnly}
          checking={checking()}
          nativeMobile={state.native}
          vsCode={state.vsCode}
          remoteDesktop={state.remoteDesktop}
          restartAction={state.localDesktop ? "app" : undefined}
          reprobe={state.reprobe ? async () => probe("reprobe:current-runtime")() : undefined}
          checkServerAvailability={check}
          runRestart={async (kind) => probe(`restart:${kind}`)()}
          buildDiagnosticLog={async () => "Recovery fixture log"}
          leaveForServerList={async () => { probe("disconnect:mobile-disconnected")(); serverList.set(true); unavailable.set(null); }}
          noticeHost={state.host ? (notice) => <View testID="composer-notice">{notice}</View> : undefined}
        />
      ) : null}
      <Toaster />
    </View>
  );
}
