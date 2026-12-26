import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { opencodeClient } from "@/lib/opencode/client";
import type { PermissionRequest, Session } from "@/lib/opencode/model";
import { useConfigStore } from "@/stores/useConfigStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { applyGlobalBlockingRequestEvents } from "@/sync/global-blocking-requests";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { SubagentsSurface } from "../../src/app/surfaces/subagents";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { installShortcutBridge } from "../../src/host/shortcut-bridge";
import { PermissionDock } from "../../src/ui/permission-dock";
import { installComposerSync } from "./composer-sync";

const DIRECTORY = "/work/app";
installComposerSync(DIRECTORY);
bridgeI18n();
installShortcutBridge();
useConfigStore.setState({ isConnected: true });

const permission: PermissionRequest = { id: "per_1", sessionID: "child", action: "shell", resources: ["git push origin main"], save: ["git push *"] };
const failing = signal(true);
const replies = signal<readonly string[]>([]);
Object.assign(opencodeClient, {
  listPendingForms: async () => [],
  listPendingPermissions: async () => [{ ...permission }],
  replyToPermission: async (_session: string, id: string, reply: string, options?: { message?: string }) => {
    replies.update((sent) => [...sent, `${id}:${reply}:${options?.message ?? ""}`]);
    if (failing()) throw new Error("reply failed");
    return true;
  },
});

const session = (id: string, cost: number, parentID?: string): Session => ({
  id, title: id, projectID: "project", directory: DIRECTORY, cost, parentID, agent: "build",
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 + cost },
});
let cost = 0;
const publish = () => {
  cost += 1;
  for (const item of [session("parent", 0), session("child", cost, "parent")]) useGlobalSessionsStore.getState().upsertSession(item);
};
publish();
useSessionUIStore.setState({ currentSessionId: "parent", currentSessionDirectory: DIRECTORY });
applyGlobalBlockingRequestEvents(DIRECTORY, [{ type: "permission.asked", properties: permission }]);

const docked = signal(false);
const dockReplies = signal<readonly string[]>([]);

mount(() => (
  <View class="h-[900px] w-[900px]">
    <View testID="refresh" role="button" onPress={publish}><Text>refresh</Text></View>
    <View testID="recover" role="button" onPress={() => failing.set(false)}><Text>recover</Text></View>
    <View testID="show-dock" role="button" onPress={() => docked.set(!docked())}><Text>dock</Text></View>
    <Text testID="replies">{`panel ${replies().join("|")}`}</Text>
    <Text testID="dock-replies">{`dock ${dockReplies().join("|")}`}</Text>
    <View class="h-[420px]"><SubagentsSurface testID="p" directory={DIRECTORY} /></View>
    <View class="relative mt-[250px]">
      <PermissionDock testID="dock" sessionId="parent" directory={DIRECTORY} hidden={!docked()} permissions={[permission]}
        shortcutHints={() => ({ permission_deny: "x" })}
        respond={async (_permission, reply, note) => { dockReplies.update((sent) => [...sent, `${reply}:${note ?? ""}`]); }} />
    </View>
  </View>
));
