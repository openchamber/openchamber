import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import type { GitAPI } from "@/lib/api/types";
import { applyNodeMarks, parseNodeMarks } from "@/lib/locations/nodes-store";
import { sessionEvents } from "@/lib/sessionEvents";
import { git } from "@/lib/gitApi";
import { useGitStore } from "@/stores/useGitStore";
import { useUIStore } from "@/stores/useUIStore";

import { createWorkStatusRepository } from "../../src/app/chat/work-status-repository";
import { Button } from "../../src/ui/button";
import { CHECKOUT, LOCAL, NODE } from "./work-status-repository-keys";

applyNodeMarks(parseNodeMarks([{ id: NODE, name: "Workshop", state: "complete", reach: "online", projects: [] }]));
useUIStore.setState({ workStatusHiddenSections: [] });

const reads = signal<readonly string[]>([]);
const note = (kind: string, directory: string) => reads.update((list) => [...list, `${kind} ${directory}`]);
useGitStore.setState({
  fetchStatus: async (directory) => { note("fetch", directory); return false; },
  ensureStatus: async (directory) => { note("ensure", directory); },
});

mount(() => {
  const directory = signal(LOCAL);
  const working = signal(false);
  const visible = signal(true);
  const api: GitAPI = git;
  const repository = createWorkStatusRepository({ sessionId: () => "ses_1", directory, visible, working }, () => api);
  return (
    <View class="flex-col bg-background">
      <Button testID="machine" label="Machine" onPress={() => directory.set(CHECKOUT)} />
      <Button testID="turn" label="Turn" onPress={() => working.update((value) => !value)} />
      <Button testID="hide-section" label="Hide section" onPress={() => useUIStore.setState({ workStatusHiddenSections: ["repository"] })} />
      <Button testID="hint" label="Hint" onPress={() => sessionEvents.requestGitRefresh({ directory: directory() })} />
      <Button testID="clear" label="Clear" onPress={() => reads.set([])} />
      <Text testID="mark">{repository.machineMark?.name ?? "none"}</Text>
      <Text testID="reads">{reads().join(", ") || "no reads"}</Text>
    </View>
  );
});
