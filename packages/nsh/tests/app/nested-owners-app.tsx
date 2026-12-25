import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { git } from "@/lib/gitApi";
import type { Session } from "@/lib/opencode/model";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { nestedSessionOwners } from "../../src/app/sidebar/nested-owners";
import { select } from "../../src/state/bind";

const session = (id: string, projectID: string, directory: string): Session => ({
  id, projectID, directory, title: id, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 },
});
const sessions = [session("nested", "repo", "/elsewhere/tree"), session("plain", "notes", "/elsewhere/notes")];
const listed = signal<string[]>([]);
git.worktree.list = async (repository) => {
  listed.update((paths) => [...paths, repository]);
  return [
    { path: "/work/app/inner", branch: "main", head: "a" },
    { path: "/elsewhere/tree", branch: "side", head: "b" },
  ];
};

function App() {
  const connection = signal<string | null>("http://fixture");
  nestedSessionOwners({
    connection,
    sessions: () => sessions,
    projects: () => [{ id: "p1", normalizedPath: "/work/app" }],
    opencodeProjects: () => [{ id: "repo", worktree: "/work/app/inner", vcs: "git" }, { id: "notes", worktree: "/work/app/notes" }],
    known: () => new Set(["/work/app"]),
  });
  const owners = select(useSessionUIStore, (state) => state.nestedSessionOwners);
  const drops = signal(0);
  useSessionUIStore.subscribe((state, last) => {
    if (state.nestedSessionOwners.size < last.nestedSessionOwners.size) drops.update((count) => count + 1);
  });
  return (
    <View class="h-[200px] w-[390px]">
      <Text>{`owners:${[...owners().keys()].join(",")}`}</Text>
      <Text>{`listed:${[...new Set(listed())].join(",")}`}</Text>
      <Text>{`drops:${drops()}`}</Text>
      <Text>{`connected:${connection() !== null}`}</Text>
      <View testID="toggle" class="h-6 w-20" onPress={() => connection.update((server) => server ? null : "http://fixture")} />
    </View>
  );
}

mount(App);
