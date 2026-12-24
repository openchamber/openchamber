import "../../src/host/install";
import { installScreenProviders } from "./screen-providers";

import { mount, signal, Text, View } from "nsh";

import type { MobileAppActions } from "@/apps/MobileAppScope";
import { useGitStore } from "@/stores/useGitStore";
import { useUIStore } from "@/stores/useUIStore";
import { useGlobalSessionStatusStore } from "@/sync/global-session-status";

import type { SessionRecord } from "../../src/app/chat/work-status-sections";
import { MobileWorkspaceStatus } from "../../src/app/mobile-shell/workspace-status";
import { bridgePackagesUi } from "../../src/state/app-bridges";
import { MobileAppScope } from "../../src/ui/mobile-app-scope";

const DIRECTORY = "/work/alpha";
const SESSION = "ses_status";
installScreenProviders(DIRECTORY);

const REPLY = {
  id: "msg_reply", sessionID: SESSION, role: "assistant", providerID: "anthropic", modelID: "claude",
  time: { created: 1_000, completed: 61_000 }, cost: 0.25,
  tokens: { input: 1_000, output: 200, reasoning: 0, cache: { read: 1_000, write: 0 } },
};
// SAFETY: the sections read only the fields above; the rest of a message stays out of the fixture.
const RECORDS: SessionRecord[] = [{ info: REPLY as never, parts: [] }];

function App() {
  bridgePackagesUi();
  const log = signal<string[]>([]);
  const note = (line: string) => log.update((lines) => [...lines, line]);
  const visible = signal(true);
  useUIStore.setState({ isMobile: true });
  useGlobalSessionStatusStore.setState({ activeSessionIds: new Set() });
  // SAFETY: the Project section reads only this status; the rest of the directory's Git state stays out of the fixture.
  useGitStore.setState({
    directories: new Map([[DIRECTORY, {
      status: { current: "main", tracking: null, ahead: 0, behind: 0, isClean: false, files: [{ path: "a.ts", index: " ", working_dir: "M" }] },
    }]]) as never,
  });
  const actions: MobileAppActions = {
    showChat: () => note("chat"), openChanges: () => note("changes"), openFiles: () => note("files"),
    openSourceBoard: () => note("board"), openPlan: () => note("plan"), openReceivedPage: () => note("page"),
  };
  return (
    <View class="h-[800px] w-[390px]">
      <Text>{`log:${log().join("|")}`}</Text>
      <View testID="toggle" role="button" accessibilityLabel="toggle" onPress={() => visible.update((shown) => !shown)}><Text>toggle</Text></View>
      <MobileAppScope actions={actions}>
        <MobileWorkspaceStatus
          testID="status" sessionId={SESSION} directory={DIRECTORY} visible={visible()} onLeave={() => note("leave")}
          sectionsDialogOpen={false} onSectionsDialogOpenChange={() => undefined}
          sources={{
            messages: async () => { note("messages"); return RECORDS; },
            session: async () => ({ cost: 0.25 }),
            knowledge: async () => ({ notes: [], plans: [], memory: { global: 0, project: 0 } }),
            git: () => undefined,
          }}
        />
      </MobileAppScope>
    </View>
  );
}

mount(App);
