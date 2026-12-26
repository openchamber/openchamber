import "../../src/host/install";

import { host, mount, signal, Storage, Text, View } from "nsh";
import { z } from "zod";

import type { CreateTerminalOptions, TerminalAPI, TerminalHandlers } from "@/lib/api/types";
import { useTerminalStore } from "@/stores/useTerminalStore";

import { TerminalScreenHost } from "../../src/app/terminal/terminal-host";
import { terminalScreenWiring } from "../../src/testbuild/terminal-wiring";

const DIRECTORY = "/repo";
const OUTDATED_BUN = "This version of Bun cannot open a terminal or preview on another machine safely. Update Bun to 1.4.4 or later";
const directory = z.string().catch(DIRECTORY).parse(host.params.directory);

if (host.params.coarse) {
  const read = window.matchMedia;
  window.matchMedia = (query) => ({ ...read(query), matches: query === "(pointer: coarse)" || read(query).matches });
}

const calls: string[] = [];
const record = (entry: string) => {
  calls.push(entry);
  void Storage.setItem("calls", JSON.stringify(calls));
};

const activeTabId = () => useTerminalStore.getState().getDirectoryState(DIRECTORY)?.activeTabId ?? "";
const recordBuffer = () => {
  const text = useTerminalStore.getState().getBuffer(DIRECTORY, activeTabId()).chunks.map((chunk) => chunk.data).join("");
  void Storage.setItem("buffer", text);
};

let streamHandlers: TerminalHandlers | null = null;

const terminal: TerminalAPI = {
  async createSession(options: CreateTerminalOptions) {
    record(`create:${options.cwd}:${options.cols}x${options.rows}`);
    if (host.params.offline) throw new Error("Failed to fetch");
    return { sessionId: "pty-new", cols: options.cols ?? 80, rows: options.rows ?? 24 };
  },
  connect(sessionId, handlers, connectDirectory) {
    record(`connect:${sessionId}:${connectDirectory ?? ""}`);
    streamHandlers = handlers;
    queueMicrotask(() => {
      handlers.onEvent({ type: "snapshot", sequence: 1, data: `${sessionId} ready\r\n` });
      recordBuffer();
    });
    return { close: () => record(`detach:${sessionId}`) };
  },
  async sendInput(sessionId, input) {
    record(`input:${sessionId}:${JSON.stringify(input)}`);
  },
  async resize(payload) {
    record(`resize:${payload.sessionId}:${payload.cols}x${payload.rows}`);
  },
  async close(sessionId) {
    record(`close:${sessionId}`);
  },
  async restartSession(currentSessionId) {
    record(`restart:${currentSessionId}`);
    return { sessionId: "pty-2", cols: 80, rows: 24 };
  },
};

let listFailed = false;
const revision = signal({ revision: 0 });
const serverSessions = {
  revision,
  list: async () => {
    record("list");
    if (host.params.listFails && !listFailed) {
      listFailed = true;
      throw new Error("the server is restarting");
    }
    return JSON.stringify({ sessions: [{ sessionId: "pty-1", cwd: DIRECTORY, status: "running", createdAt: 1 }] });
  },
};

const seed = () => {
  useTerminalStore.setState({ hasHydrated: true });
  const store = useTerminalStore.getState();
  store.ensureDirectory(DIRECTORY);
  const tabId = activeTabId();
  store.setTabSessionId(DIRECTORY, tabId, "pty-1");
  store.setTabLifecycle(DIRECTORY, tabId, "running");
  store.setTabLabel(DIRECTORY, tabId, "Build shell");
};

seed();

function TerminalApp() {
  return (
    <View class="h-full w-full">
      <View role="button" testID="emit-fatal" onPress={() => streamHandlers?.onError?.(Object.assign(new Error("socket refused"), { code: "SOCKET" }), true)}>
        <Text>Fail the stream</Text>
      </View>
      <View role="button" testID="emit-outdated-bun" onPress={() => streamHandlers?.onError?.(Object.assign(new Error(OUTDATED_BUN), { code: "bun_outdated" }), false)}>
        <Text>Say the server's Bun is old</Text>
      </View>
      <View role="button" testID="emit-data" onPress={() => {
        streamHandlers?.onEvent({ type: "data", sequence: 2, data: "more output\r\n" });
        recordBuffer();
      }}>
        <Text>Stream data</Text>
      </View>
      <View role="button" testID="emit-page" onPress={() => {
        streamHandlers?.onEvent({ type: "data", sequence: 2, data: "word word word word word word word word word word word word\r\n".repeat(40) });
        recordBuffer();
      }}>
        <Text>Stream a page</Text>
      </View>
      <View role="button" testID="emit-bracketed-paste" onPress={() => streamHandlers?.onEvent({ type: "data", sequence: 2, data: "\u001b[?2004h" })}>
        <Text>Ask for marked pastes</Text>
      </View>
      <View role="button" testID="emit-preview" onPress={() => streamHandlers?.onEvent({ type: "data", sequence: 3, data: "  -> https://app.localhost\r\n" })}>
        <Text>Announce a dev server</Text>
      </View>
      <View role="button" testID="close-tab-shortcut" onPress={() => window.dispatchEvent(new Event("openchamber:close-tab"))}>
        <Text>Close tab shortcut</Text>
      </View>
      <View role="button" testID="bump-revision" onPress={() => revision.set({ revision: revision().revision + 1 })}>
        <Text>Sessions changed</Text>
      </View>
      <View class="flex-1">
        <TerminalScreenHost
          {...terminalScreenWiring}
          testID="terminal"
          directory={directory || null}
          terminal={() => terminal}
          serverSessions={serverSessions}
          attachTerminalSelection={(_directory, draft) => {
            record(`attach:${draft.terminalId}:${draft.code.includes("word")}`);
            return true;
          }}
          onLastTabClosed={() => record("last-tab-closed")}
        />
      </View>
    </View>
  );
}

mount(TerminalApp);
