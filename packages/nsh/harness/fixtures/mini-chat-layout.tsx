import { host, signal, View } from "nsh";

import { Button } from "../../src/ui/button";
import { MiniChatLayout } from "../../src/ui/mini-chat-layout";
import { miniChatDirectory, miniChatHeight, miniChatLayoutStates, miniChatProject, miniChatSessionID, miniChatTitle, miniChatUsage } from "../../src/ui/mini-chat-layout.states";
import type { MiniChatLayoutState } from "../../src/ui/mini-chat-layout.states";
import { probe } from "../probe";

function MiniChatFrame({ state }: { state: MiniChatLayoutState }) {
  return (
    <View testID="mini-chat-layout-frame" style={{ width: state.width, height: miniChatHeight, direction: state.direction ?? "ltr" }}>
      <MiniChatLayout testID="mini-chat-layout" mode={state.mode} direction={state.direction} unavailable={state.unavailable} autoOpenDraft={state.autoOpenDraft}
        macosMajor={state.window === "mac15" ? 15 : state.window === "mac26" ? 26 : 0}
        windowControlsLayout={{ usesFramelessChrome: state.window === "windows", side: state.side ?? "right" }}
        currentSessionId={state.session ? miniChatSessionID : null}
        session={state.session ? { title: state.session === "titled" ? miniChatTitle : "  ", directory: miniChatDirectory } : null}
        contextUsage={miniChatUsage(state)}
        draftOpen={!!state.draftTarget} draftProjectId={state.draftTarget === "project" ? miniChatProject.id : null} currentDirectory={miniChatDirectory}
        isChatContext={state.draftTarget === "chat"} sessionPlace={{ openDirectory: miniChatDirectory, projectLabel: miniChatProject.label, branchLabel: null }}
        readPinned={async () => !state.unpinned}
        setPinned={async (pinned) => {
          probe(`mini-chat-layout:pin:${pinned}`)();
          if (state.pinFails) throw new Error("Window pin rejected");
        }}
        focusMain={async (payload) => {
          probe(`mini-chat-layout:focus:${JSON.stringify(payload)}`)();
          return !state.focusFails;
        }}
        closeCurrentWindow={probe("mini-chat-layout:close")} />
    </View>
  );
}

export function MiniChatLayoutFixture() {
  const state = signal(miniChatLayoutStates.find((item) => item.id === host.params.only) ?? miniChatLayoutStates[0]);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {host.params.only ? null : (
        <View class="max-w-[520px] flex-row flex-wrap gap-1">
          {miniChatLayoutStates.map((item) => <Button testID={`mini-chat-case-${item.id}`} variant="outline" size="sm" label={item.id} onPress={() => state.set(item)} />)}
        </View>
      )}
      {miniChatLayoutStates.map((item) => state() === item ? <MiniChatFrame state={item} /> : null)}
    </View>
  );
}
