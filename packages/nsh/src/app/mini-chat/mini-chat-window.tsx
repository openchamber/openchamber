import { platform, View } from "nsh";
import { Window } from "nsh/desktop";

import { sessions, transcript } from "../../sources/desktop-data";
import { windowFrame, windowTitleBar } from "../../host/title-bar";
import { macosMajorOf } from "../../host/title-bar-layout";
import { direction } from "../../lib/i18n";
import { MiniChat } from "./MiniChat";

const MINI_CHAT_ID = "mini-chat";

const openChat = () => transcript().session;

function MiniChatWindowBody() {
  const directory = () => sessions().items.find((item) => item.id === openChat())?.directory ?? null;
  return (
    <View style={{ direction: direction() }} class="flex-1 bg-background text-[1rem] leading-[1.5] font-normal text-foreground antialiased">
      <MiniChat testID={MINI_CHAT_ID} sessionId={openChat()} directory={directory()}
        macosMajor={platform.os === "macos" ? macosMajorOf(platform.version) : undefined} />
    </View>
  );
}

export function openMiniChatWindow(sessionId?: string, select?: (sessionId: string) => void): boolean {
  if (sessionId && sessionId !== openChat()) select?.(sessionId);
  if (!sessionId && !openChat()) return false;
  const existing = Window.get(MINI_CHAT_ID);
  if (existing) {
    existing.focus();
    return true;
  }
  const main = Window.get("main");
  const window = Window.open(() => <MiniChatWindowBody />, {
    id: MINI_CHAT_ID,
    title: "OpenChamber Mini Chat",
    frame: windowFrame(),
    titleBar: windowTitleBar(),
    defaultSize: { width: 520, height: 760 },
    minSize: { width: 360, height: 480 },
    restoreBounds: true,
  });
  main?.on("close", () => window.close());
  return true;
}
