import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { webSessionAuth } from "../../src/app/connection/web-session-auth";
import { syncSessionList } from "../../src/app/session-list-sync";
import { filesystemHome } from "../../src/sources/filesystem-home";
import { select } from "../../src/state/bind";

const lists = signal<string[]>([]);
let locked = true;
const held = signal(false);
let release = () => {};
let checks = new AbortController();

const answer = (status: number, body: string) =>
  new Response(body, { status, headers: { "Content-Type": "application/json" } });

globalThis.fetch = async (input) => {
  const url = new URL(input instanceof Request ? input.url : String(input), "http://test.invalid");
  if (url.pathname === "/api/session" && url.searchParams.get("limit") === "500") lists.update((list) => [...list, url.searchParams.get("parentID") === "null" ? "roots" : "all"]);
  if (url.pathname === "/auth/session" && held()) await new Promise<void>((resolve) => { release = resolve; });
  if (locked) return answer(401, JSON.stringify({}));
  if (url.pathname === "/api/fs/home") return answer(200, JSON.stringify({ home: "/home/me", chatsRoot: "/home/me/chats" }));
  if (url.pathname === "/api/version") return answer(200, JSON.stringify({ compatibility: { capabilities: ["api.session-roots-only.v1"] } }));
  if (url.pathname === "/api/session") return answer(200, JSON.stringify({ data: [], cursor: {} }));
  return answer(200, JSON.stringify({}));
};

function Shell() {
  syncSessionList(() => true);
  return <Text>shell</Text>;
}

function App() {
  const shell = signal(false);
  const auth = webSessionAuth();
  const gate = signal("none");
  const loaded = select(useGlobalSessionsStore, (state) => state.hasLoaded);
  const check = () => void auth.checkStatus(checks.signal).then(({ kind }) => gate.set(kind));
  return (
    <View class="h-[320px] w-[390px]">
      <Text>{`gate:${gate()}`}</Text>
      <Text>{`lists:${lists().join() || "none"}`}</Text>
      <Text>{`loaded:${loaded()}`}</Text>
      <Text>{`home:${filesystemHome()?.home ?? "none"}`}</Text>
      <View testID="hold" class="h-6 w-20" onPress={() => { locked = false; held.set(true); }} />
      <View testID="release" class="h-6 w-20" onPress={() => { held.set(false); release(); }} />
      <View testID="replaced" class="h-6 w-20" onPress={() => { check(); checks.abort(); checks = new AbortController(); }} />
      <View testID="check" class="h-6 w-20" onPress={check} />
      <View testID="unlock" class="h-6 w-20" onPress={() => { locked = false; check(); }} />
      <View testID="shell" class="h-6 w-20" onPress={() => shell.set(true)} />
      <If when={shell()}><Shell /></If>
    </View>
  );
}

mount(App);
