import { Workspace } from "openchamber-native";

import { filesystemHome } from "../../sources/filesystem-home";
import { createNativeChatData } from "../chat/native-chat-data";
import type { MiniChatData } from "./mini-chat-data";

const git = await Workspace.git();

export function createNativeMiniChatData(): MiniChatData {
  return {
    ...createNativeChatData(),
    branches: () => git().entries,
    home: () => {
      const home = filesystemHome();
      return home ? { home: home.home, roots: home.roots } : null;
    },
  };
}
