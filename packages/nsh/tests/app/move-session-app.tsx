import { installScreenProviders } from "./screen-providers";
import { mount, signal, Storage, View } from "nsh";

import type { Session } from "@/lib/opencode/model";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";

import { Button } from "../../src/ui/button";
import { MoveSessionDialog } from "../../src/ui/move-session-dialog";
import { Toaster } from "../../src/ui/sonner";
import { DESTINATION, MOVES, SOURCE } from "./move-session-keys";

const moves: string[] = [];
const nativeFetch = globalThis.fetch;
globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const request = new Request(new URL(String(input instanceof Request ? input.url : input), "http://stand.invalid"), input instanceof Request ? input : init);
  const { pathname } = new URL(request.url);
  if (!pathname.startsWith("/api/")) return nativeFetch(input, init);
  const moved = /^\/api\/session\/([^/]+)\/move$/.exec(pathname);
  if (moved) {
    const { directory } = await request.json();
    moves.push(`${moved[1]} ${directory}`);
    void Storage.setItem(MOVES, JSON.stringify(moves));
    return new Response(null, { status: 204 });
  }
  if (pathname === "/api/session/active") return Response.json({ data: {} });
  return Response.json({ error: "not in the stand" }, { status: 404 });
};

installScreenProviders(SOURCE);

const session = (id: string, parentID?: string): Session => ({
  id, parentID, title: id, directory: SOURCE, projectID: "alpha", time: { created: 1, updated: 1 },
  cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
});
useGlobalSessionsStore.getState().upsertSessions([session("root"), session("child", "root"), session("grandchild", "child"), session("other")]);
useSessionDisplayStore.setState({ projectSortOrder: "z-a" });
useProjectsStore.setState({ projects: [{ id: "alpha", path: SOURCE }, { id: "beta", path: DESTINATION, label: "Second project" }], activeProjectId: "alpha" });

const move = signal<{ sessionId: string; directory: string } | null>(null);

mount(() => (
  <View class="h-[700px] w-[900px] bg-background">
    <Button testID="open" label="Move" onPress={() => {
      useDirectoryStore.setState({ homeDirectory: "/repo" });
      move.set({ sessionId: "child", directory: SOURCE });
    }} />
    {move() ? (
      <MoveSessionDialog testID="move" open onOpenChange={(open) => { if (!open) move.set(null); }} sessionId={move()?.sessionId ?? ""} sourceDirectory={move()?.directory ?? ""} />
    ) : null}
    <Toaster />
  </View>
));
