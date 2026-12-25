import { installScreenProviders } from "./screen-providers";
import { host, mount, signal, Storage, View, windowSize } from "nsh";

import { parseNodeMarks, useNodesStore } from "@/lib/locations/nodes-store";
import { opencodeClient } from "@/lib/opencode/client";
import type { Session } from "@/lib/opencode/model";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { createSessionFolder } from "../../src/app/composer/session-folder";
import { Button } from "../../src/ui/button";
import { Toaster } from "../../src/ui/sonner";
import { CHECKOUT, LOST, MOVES, NODE } from "./folder-gone-keys";

const local = host.params.place === "local";
const folder = local ? "/repo/lost-worktree" : LOST;
const moves: string[] = [];
let release = () => {};
const held = new Promise<void>((resolve) => { release = resolve; });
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
    await held;
    return new Response(null, { status: 204 });
  }
  if (pathname === "/api/fs/directory-stats") {
    const { paths }: { paths: string[] } = await request.json();
    return Response.json({ results: paths.map((path) => ({ path, reason: "not-found" })) });
  }
  if (pathname === "/api/session/active") return Response.json({ data: {} });
  return Response.json({ error: "not in the stand" }, { status: 404 });
};

installScreenProviders(folder);
opencodeClient.getLocationAvailability = async () => "missing";

const checkout = (directory: string) => ({ directory, path: directory.replace(`/nodes/${NODE}`, ""), name: "Gamma" });
useNodesStore.getState().applyMarks(parseNodeMarks([{
  id: NODE, name: "Build server", hubName: "Laptop", state: "complete", reach: "online",
  projects: [checkout(CHECKOUT), checkout(`${CHECKOUT}-two`)],
}]) ?? []);

const session = (id: string, directory: string, parentID?: string): Session => ({
  id, parentID, title: id, directory, projectID: "gamma", time: { created: 1, updated: 1 },
  cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
});
useGlobalSessionsStore.getState().upsertSessions([
  session("root", folder), session("child", folder, "root"), session("grandchild", folder, "child"), session("other", folder),
  ...(host.params.checkouts === "later" ? [] : [session("settled", CHECKOUT)]),
  ...(host.params.checkouts === "2" ? [session("settled-two", `${CHECKOUT}-two`)] : []),
]);

const busy = signal(false);
// An open dialog covers the buttons, so a narrower window starts the work under it.
const working = () => busy() || windowSize().width < 900;

function Row() {
  const lost = createSessionFolder(() => folder);
  return (
    <>
      {lost.row("root", working)}
      <Button testID="busy" label="Busy" onPress={() => busy.set(!busy())} />
    </>
  );
}

mount(() => (
  <View class="h-[700px] w-[900px] bg-background">
    <Row />
    <Button testID="settle" label="Settle" onPress={() => useGlobalSessionsStore.getState().upsertSessions([session("settled", CHECKOUT)])} />
    <Button testID="answer" label="Answer" onPress={() => release()} />
    <Toaster />
  </View>
));
