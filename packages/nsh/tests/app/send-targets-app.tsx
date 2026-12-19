import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { opencodeClient } from "@/lib/opencode/client";
import { useMultiRunStore } from "@/stores/useMultiRunStore";
import { useConfigStore } from "@/stores/useConfigStore";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSnippetsStore } from "@/stores/useSnippetsStore";

import { probe } from "../../harness/probe";
import { ComposerHost } from "../../src/app/composer/ComposerHost";
import { createParallelRun } from "../../src/app/composer/parallel-run";
import { createPermissionControl } from "../../src/app/composer/permission-control";
import { Button } from "../../src/ui/button";
import { Toaster } from "../../src/ui/sonner";
import { catalogFor } from "./composer-context-catalog";
import { installComposerContextProviders } from "./composer-context-providers";
import { installComposerSync } from "./composer-sync";

const FIRST = { id: "ses_1", directory: "/work/one" };
const SECOND = { id: "ses_2", directory: "/work/two" };
const rowOf = ({ id, directory }: typeof FIRST) => ({
  id, projectId: "p1", directory, title: id, created: 1, updated: 1, busy: false, cost: 0, subagents: 0, additions: 0, deletions: 0,
});

installComposerContextProviders();
installComposerSync(FIRST.directory, [rowOf(FIRST), rowOf(SECOND)]);
const activate = (scope: string, directory: string) => {
  const catalog = catalogFor(scope);
  const helper = { ...catalog.agents[0], id: `${scope}-helper`, name: `${scope}-helper`, displayName: `${scope}-helper`, mode: "subagent" as const };
  useConfigStore.setState({ ...catalog, agents: [...catalog.agents, helper], activeDirectoryKey: directory, settingsDefaultsLoaded: true });
};
useConfigStore.setState({ activateDirectory: async () => undefined });
useDirectoryStore.getState().setDirectory(FIRST.directory, { showOverlay: false });
activate("one", FIRST.directory);

let finish: (error?: Error) => void = () => {};
const answered = () => new Promise<void>((resolve, reject) => {
  finish = (error) => (error ? reject(error) : resolve());
});
opencodeClient.getLocationAvailability = async () => "available";
opencodeClient.shellSession = async ({ sessionId, command }) => {
  probe(`shell:${sessionId}:${command}`)();
  await answered();
};
let holdSnippets = false;
useSnippetsStore.setState({ expandText: async (text: string) => {
  if (holdSnippets) await answered();
  return text;
} });
const sendMessage = opencodeClient.sendMessage.bind(opencodeClient);
opencodeClient.sendMessage = async (message) => {
  probe(`sent:${message.id}:${message.providerID}:${message.agentMentions?.[0]?.name ?? "-"}`)();
  return sendMessage(message);
};
opencodeClient.getSession = async (id) => {
  probe(`mode-of:${id}`)();
  throw new Error("Not found");
};

const shown = signal(FIRST);
const draftId = signal(1);
const permission = () => createPermissionControl({
  sessionId: () => "ses_parent", draft: () => false, directory: () => FIRST.directory, rows: () => [],
  btw: () => ({ parentId: "ses_parent", forkId: "ses_fork" }),
});

useProjectsStore.setState({ projects: [{ id: "p1", path: FIRST.directory }], activeProjectId: "p1" });
useMultiRunStore.setState({ createMultiRun: async (params) => {
  probe(`run:${params.name}`)();
  await answered();
  return { groupSlug: "run", groupKey: "run", sessionIds: ["ses_run"], firstSessionId: "ses_run", failedCount: 0 };
} });
let file: (bytes: Uint8Array<ArrayBuffer>) => void = () => {};
const slowFile = () => {
  const pending = new File(["notes"], "notes.txt", { type: "text/plain" });
  pending.bytes = () => new Promise((resolve) => { file = resolve; });
  return pending;
};
const attachment = { id: 1, filename: "notes.txt", mimeType: "text/plain", size: 5, source: "pick" as const, file: slowFile() };
let typed = "Try it [notes.txt]";
const editor = { text: () => typed, attachments: () => [attachment] };

function Controls() {
  const control = permission();
  const run = createParallelRun({
    enabled: true, draftOpen: () => true, projectId: () => "p1", draftId, editor: () => editor,
    setText: () => undefined, clear: probe("run-cleared"), reportFailure: (error) => probe(`run-failed:${String(error)}`)(),
  });
  return (
    <View>
      <Button testID="cycle-mode" label="Cycle the mode" onPress={() => control.footer().onCyclePermissionMode()} />
      <Button testID="run-open" label="Open a parallel run" onPress={run.open} />
      <Button testID="run-launch" label="Launch" onPress={() => run.footer()?.onLaunch()} />
      <Text testID="run-state">{() => `run ${run.footer() ? "open" : "closed"} ${run.footer()?.launching ? "launching" : "idle"}`}</Text>
      <Button testID="type-since" label="Type more" onPress={() => { typed = "Something new"; }} />
      <Button testID="next-draft" label="Another draft" onPress={() => draftId.set(2)} />
      <Button testID="file-read" label="The file is read" onPress={() => file(new Uint8Array(5))} />
    </View>
  );
}

mount(() => (
  <View class="flex-1 bg-background">
    <ComposerHost sessionId={shown().id} directory={shown().directory} draft={false} testID="composer-host" />
    <Button testID="second" label="Second chat" onPress={() => { shown.set(SECOND); activate("two", SECOND.directory); }} />
    <Button testID="hold" label="Hold the send" onPress={() => { holdSnippets = true; }} />
    <Button testID="finish" label="Answer" onPress={() => finish()} />
    <Button testID="folder-gone" label="The folder is gone" onPress={() => finish(Object.assign(new Error("gone"), { tag: "LocationNotFoundError" }))} />
    <Controls />
    <Toaster />
  </View>
));
