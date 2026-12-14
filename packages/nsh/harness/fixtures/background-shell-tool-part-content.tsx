import { host, platform, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { BackgroundShellToolPartContent } from "../../src/ui/background-shell-tool-part-content";
import type { BackgroundShellToolPartContentProps } from "../../src/ui/background-shell-tool-part-content";
import { DIRECTORY, LIVE, running, shellPart, shellState, stoppedMessages, UNIT } from "../../src/ui/background-shell-tool-part-content.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

export function BackgroundShellToolPartContentFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = shellState(String(host.params.unit ?? ""));
  const expanded = signal(state.expanded === true);
  const command = signal(state.running ? running : undefined);
  const messages = signal(state.messages ?? []);
  const output = signal("");
  const ready = signal(!state.locale);
  if (state.locale) void showLocale(state.locale).then(() => ready.set(true));
  const part = shellPart(state.running && !state.messages?.length ? Date.now() : undefined);
  const observe: BackgroundShellToolPartContentProps["observeShellOutput"] = (shellID, directory) => {
    probe(`read:${shellID}:${directory}`)();
    output.set(state.liveOutput ?? (state.expanded ? "" : LIVE));
    return probe(`release:${shellID}:${directory}`);
  };
  const stop: BackgroundShellToolPartContentProps["stopBackgroundShells"] = async (request) => {
    const [shell] = request.shells;
    probe(`stop:${request.sessionID}:${request.sessionDirectory}:${shell.shellID}:${shell.shellDirectory}:${shell.command}`)();
    if (state.stopFails) throw new Error("Fixture stop failed");
    if (state.stopPending) return new Promise<void>(() => undefined);
    command.set(undefined);
    messages.set(stoppedMessages);
  };
  return () => ready() ? (
    <View testID="fixture" class="bg-background" style={{ width: state.width ?? 600, minHeight: 100, direction: state.locale === "ar" ? "rtl" : "ltr" }}>
      <BackgroundShellToolPartContent part={part} isExpanded={expanded()} isMobile={false} animateTailText={false} testID={UNIT}
        shellID={running.id} directory={DIRECTORY} running={command()} messages={messages()} stoppedFromForeground={state.foregroundStop}
        liveOutput={output()} observeShellOutput={observe} stopBackgroundShells={stop}
        onToggle={(toolId: string) => { probe(`toggle:${toolId}`)(); expanded.set(!expanded()); }} />
      {state.stopFails ? <Toaster /> : null}
    </View>
  ) : null;
}
