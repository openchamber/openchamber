import { installScreenProviders } from "./screen-providers";
import { mount, signal, Storage, Text, untracked, View } from "nsh";
import { Workspace } from "openchamber-native";

import { confirmChatRoots } from "@/lib/chatDirectoryRoots";
import { applyNodeMarks, parseNodeMarks } from "@/lib/locations/nodes-store";
import type { Session } from "@/lib/opencode/model";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useSpaceArchivesStore } from "@/lib/spaces/space-archives";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { createMessageQueueTarget, getMessageQueueKey, useMessageQueueStore } from "@/stores/messageQueueStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { promptAccess } from "../../src/app/chat/prompt-access";
import { ReadOnlySessionRows } from "../../src/app/composer/read-only-rows";
import { Button } from "../../src/ui/button";
import { ComposerSlot } from "../../src/ui/composer-slot";
import { composerSlotStates } from "../../src/ui/composer-slot.states";
import { Toaster } from "../../src/ui/sonner";
import { CHECKOUT, NODE, PLACES, REQUESTS, type Place } from "./prompt-access-keys";

const PROJECT = "/work/app";
const missing = new Set([PLACES.gone, PLACES.machine]);
const moves: string[] = [];
const nativeFetch = globalThis.fetch;
globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const request = new Request(new URL(String(input instanceof Request ? input.url : input), "http://stand.invalid"), input instanceof Request ? input : init);
  const { pathname } = new URL(request.url);
  if (!pathname.startsWith("/api/")) return nativeFetch(input, init);
  if (pathname === "/api/fs/directory-stats") {
    const { paths }: { paths: string[] } = await request.json();
    return Response.json({ results: paths.map((path) => (missing.has(path) ? { path, reason: "not-found" } : { path, isDirectory: true })) });
  }
  const moved = /\/session\/([^/]+)\/move$/.exec(pathname);
  if (moved) {
    const { directory } = await request.json();
    moves.push(`${moved[1]} ${directory}`);
    void Storage.setItem(REQUESTS, JSON.stringify(moves));
    return new Response(null, { status: 204 });
  }
  if (pathname.endsWith("/session/active")) return Response.json({ data: {} });
  return Response.json({ error: "not in the stand" }, { status: 404 });
};
Workspace.opencodeProjects = async () => () => ({ loaded: true, items: [{ id: "app", worktree: PROJECT }] });

installScreenProviders(PROJECT);
confirmChatRoots(getRuntimeKey(), { configured: "/chats", legacy: "/chats", canonicalConfigured: "/chats", canonicalLegacy: "/chats" });
useProjectsStore.setState({ projects: [{ id: "p1", path: PROJECT, label: "App" }], activeProjectId: "p1", hasServerSnapshot: true });
useSpaceArchivesStore.setState({ byDirectory: new Map([[PLACES.space, { spaceId: "space1", name: "Lab", directory: PLACES.space }]]) });
applyNodeMarks(parseNodeMarks([{
  id: NODE, name: "Workshop", state: "complete", reach: "online",
  projects: [{ directory: CHECKOUT, path: "/srv/app", name: "app", hubProjectDirectory: PROJECT }],
}]));

const movedTo = { nodeId: NODE, machine: "Workshop", sessionId: "there", directory: CHECKOUT, key: "k", at: 1 };
const session = (place: Place): Session => ({
  id: place, title: place, directory: PLACES[place], projectID: "app", time: { created: 1, updated: 1 },
  cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  parentID: place === "child" || place === "outsideChild" ? "project" : undefined,
  metadata: place === "moved" ? { openchamber: { movedTo } } : undefined,
});
const isPlace = (name: string): name is Place => Object.hasOwn(PLACES, name);
const places = Object.keys(PLACES).filter(isPlace);
useGlobalSessionsStore.getState().upsertSessions(places.map(session));

const queuePlace = createMessageQueueTarget("gone", PLACES.gone, getRuntimeKey());
if (queuePlace) useMessageQueueStore.setState({ queuedMessages: { [getMessageQueueKey(queuePlace)]: [{ id: "q1", content: "Run the tests", createdAt: 1 }] } });

const discover = (state: "loading" | "ready" | "error", worktrees: string[] = []) => useSessionUIStore.setState({
  worktreeDiscoveryByProject: new Map([[PROJECT, state]]),
  availableWorktreesByProject: new Map([[PROJECT, worktrees.map((path) => ({ path, projectDirectory: PROJECT, branch: "fix", label: "fix" }))]]),
});
discover("loading");

mount(() => {
  const place = signal<Place>("project");
  const directory = () => PLACES[place()];
  const access = promptAccess({ sessionId: place, directory, session: () => session(place()) });
  return (
    <View class="h-[700px] w-[900px] flex-col bg-background">
      {places.map((name) => <Button testID={`open-${name}`} label={name} onPress={() => place.set(name)} />)}
      <Button testID="worktrees-fail" label="Worktrees fail" onPress={() => discover("error")} />
      <Button testID="worktrees-load" label="Worktrees load" onPress={() => discover("ready", [PLACES.worktree])} />
      <Button testID="worktrees-again" label="Worktrees load again" onPress={() => discover("loading")} />
      {untracked(() => (
        <ComposerSlot
          {...composerSlotStates[0].props}
          testID="slot"
          currentSessionId={place()}
          directory={directory()}
          promptReadOnly={access.readOnly()}
          spaceArchiveName={access.spaceArchiveName()}
          outsideFolder={access.outsideFolder()}
          folderMove={access.folderMove}
          readOnlyRows={access.readOnly() ? <ReadOnlySessionRows sessionId={place()} directory={directory()} folderInBanner={access.outsideFolder() !== undefined} busy={false} /> : null}
          operatorChild={access.operatorChild()}
          sessionStatusType="idle"
          onResumeToLatest={() => undefined}
          scrollToBottomOnSend={() => undefined}
          renderChatInput={() => <Text testID="writable">composer here</Text>}
        />
      ))}
      <Toaster />
    </View>
  );
});
