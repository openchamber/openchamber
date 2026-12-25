import "../../src/host/install";

import { mount, signal, View } from "nsh";

import { opencodeClient } from "@/lib/opencode/client";
import type { FormRequest, PermissionRequest, Session } from "@/lib/opencode/model";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { liveForms } from "../../src/app/composer/live-forms";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { Button } from "../../src/ui/button";
import { FormDock } from "../../src/ui/form-dock";
import { installComposerSync } from "./composer-sync";

const DIRECTORY = "/work/app";
installComposerSync(DIRECTORY);

const form = (id: string, sessionID: string, title: string): FormRequest => ({ id, sessionID, title, fields: [{ key: "a", type: "string", title: "Where" }] });
const formReads = signal(0);
const shown = signal("parent");
const permission: PermissionRequest = { id: "per_1", sessionID: "grandchild", action: "read", resources: ["notes"] };
Object.assign(opencodeClient, {
  listPendingForms: async () => { formReads.update((count) => count + 1); return [form("frm_1", "grandchild", "Pick a target"), form("frm_2", "stranger", "Not for this chat")]; },
  listPendingPermissions: async () => [permission],
});

const session = (id: string, parentID?: string): Session => ({
  id, title: id, projectID: "project", directory: DIRECTORY, cost: 0, parentID,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 },
});
const arrive = () => {
  for (const item of [session("child", "parent"), session("grandchild", "child"), session("stranger", "elsewhere")]) useGlobalSessionsStore.getState().upsertSession(item);
};

function App() {
  const requests = liveForms(shown, () => DIRECTORY, () => null, { mode: "dock", onClearanceChange: () => undefined });
  return (
    <View class="flex-1 bg-background">
      <Button testID="arrive" label="Subagents arrive" onPress={arrive} />
      <Button testID="permissions" label={`Permissions: ${requests.childPermissions().map((item) => item.id).join()}`} />
      <Button testID="switch" label={`Forms read: ${formReads()}`} onPress={() => shown.set("stranger")} />
      <View class="relative mt-[400px]"><FormDock {...requests.dock} testID="dock" forms={requests.dock.forms} sessionId={shown()} directory={DIRECTORY} hidden={false} /></View>
    </View>
  );
}

bridgeI18n();
mount(App);
