import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import type { Message, Part, SessionStatus } from "@/lib/opencode/model";
import { useGuestsStore } from "@/lib/guests/store";
import { opencodeClient } from "@/lib/opencode/client";
import { ChildStoreManager } from "./child-store";
import { useGlobalSessionStatusStore } from "./global-session-status";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { flushUiBlockRepairReports, startUiBlockRepairReports, uiBlockRepairReportId } from "./ui-block-repair-report";
import { findInvalidReplyBlocks } from "@/components/chat/uiBlocks/replyBlocks";
import { NO_EXTENSION_BLOCKS } from "@/components/chat/uiBlocks/catalog";

const DIRECTORY = "/work/project";
const SESSION_ID = "ses_1";
const MESSAGE_ID = "msg_1";

const assistantMessage = (): Message => ({
  id: MESSAGE_ID, sessionID: SESSION_ID, role: "assistant",
  time: { created: 1, completed: 2 },
}) as Message;

const textPart = (text: string): Part => ({
  id: "prt_1", sessionID: SESSION_ID, messageID: MESSAGE_ID, type: "text", text,
}) as Part;

const fence = (program: string) => `Before.\n\n\`\`\`openui-lang\n${program}\n\`\`\`\n\nAfter.`;

describe("findInvalidReplyBlocks", () => {
  test("reports blocks that drew nothing and leaves drawn blocks alone", () => {
    expect(findInvalidReplyBlocks(fence('root = Stack([missingThing])'), NO_EXTENSION_BLOCKS)
      .map((block) => block.errors.join("; "))).toEqual(["Undefined names: missingThing"]);
    expect(findInvalidReplyBlocks(fence('root = Stack([Text("ok")])'), NO_EXTENSION_BLOCKS)).toEqual([]);
    expect(findInvalidReplyBlocks(fence('root = Stack([Text("ok"), Bogus(1)])'), NO_EXTENSION_BLOCKS)).toEqual([]);
    expect(findInvalidReplyBlocks(fence('root = Stack([Text("a")'), NO_EXTENSION_BLOCKS).length).toBe(1);
  });
});

describe("startUiBlockRepairReports", () => {
  let manager: ChildStoreManager;
  let stop: (() => void) | null = null;
  let admitted: Array<Parameters<typeof opencodeClient.admitSyntheticNote>[0]>;

  const seed = (text: string) => {
    const store = manager.ensureChild(DIRECTORY, { bootstrap: false });
    store.setState({ message: { [SESSION_ID]: [assistantMessage()] }, part: { [MESSAGE_ID]: [textPart(text)] } });
    useGlobalSessionStatusStore.setState({
      statusById: new Map([[SESSION_ID, { status: { type: "busy" } as SessionStatus, directory: DIRECTORY }]]),
      activeSessionIds: new Set([SESSION_ID]),
    });
  };

  const settle = () => {
    useGlobalSessionStatusStore.setState({ activeSessionIds: new Set<string>() });
  };

  beforeEach(() => {
    useGlobalSessionsStore.getState().resetForRuntimeSwitch();
    manager = new ChildStoreManager();
    admitted = [];
    spyOn(opencodeClient, "admitSyntheticNote").mockImplementation(async (args) => {
      admitted.push(args);
    });
    useGuestsStore.setState({ status: "ready", guests: [] });
  });

  afterEach(() => {
    stop?.();
    stop = null;
    manager.disposeAll();
    useGlobalSessionStatusStore.setState({ statusById: new Map(), activeSessionIds: new Set() });
    useGuestsStore.setState({ status: "idle", guests: [] });
  });

  test("records one no-wake report per invalid reply at turn end", async () => {
    seed(fence('root = Stack([missingThing])'));
    stop = startUiBlockRepairReports(manager);
    settle();
    await flushUiBlockRepairReports();
    expect(admitted).toHaveLength(1);
    const [call] = admitted;
    expect(call.sessionID).toBe(SESSION_ID);
    expect(call.id).toBe(uiBlockRepairReportId(SESSION_ID, MESSAGE_ID));
    expect(call.text).toContain("Undefined names: missingThing");
    expect(call.metadata).toMatchObject({ source: "openchamber-ui-block-report", messageID: MESSAGE_ID });

    useGlobalSessionStatusStore.setState({ activeSessionIds: new Set([SESSION_ID]) });
    settle();
    await flushUiBlockRepairReports();
    expect(admitted).toHaveLength(1);
  });

  test("resolves the directory from the global record when the status entry is gone", async () => {
    seed(fence('root = Stack([missingThing])'));
    const { useGlobalSessionsStore } = await import("@/stores/useGlobalSessionsStore");
    useGlobalSessionsStore.getState().applySnapshot([
      { id: SESSION_ID, directory: DIRECTORY } as never,
    ], []);
    useGlobalSessionStatusStore.setState({ statusById: new Map() });
    stop = startUiBlockRepairReports(manager);
    settle();
    await flushUiBlockRepairReports();
    expect(admitted).toHaveLength(1);
  });

  test("processes a settle whose message lands after the idle publish", async () => {
    const store = manager.ensureChild(DIRECTORY, { bootstrap: false });
    useGlobalSessionStatusStore.setState({
      statusById: new Map([[SESSION_ID, { status: { type: "busy" } as SessionStatus, directory: DIRECTORY }]]),
      activeSessionIds: new Set([SESSION_ID]),
    });
    stop = startUiBlockRepairReports(manager);
    settle();
    await flushUiBlockRepairReports();
    expect(admitted).toHaveLength(0);

    store.setState({ message: { [SESSION_ID]: [assistantMessage()] }, part: { [MESSAGE_ID]: [textPart(fence('root = Stack([missingThing])'))] } });
    await flushUiBlockRepairReports();
    expect(admitted).toHaveLength(1);
  });

  test("checks a late final step that lands after intermediate steps settled", async () => {
    seed(fence('root = Stack([missingThing])'));
    stop = startUiBlockRepairReports(manager);
    settle();
    await flushUiBlockRepairReports();
    expect(admitted).toHaveLength(1);

    const store = manager.getChild(DIRECTORY);
    const second = { ...assistantMessage(), id: "msg_2" } as Message;
    const secondPart = { ...textPart(fence('root = Stack([missingThing])')), id: "prt_2", messageID: "msg_2" } as Part;
    store?.setState({
      message: { [SESSION_ID]: [assistantMessage(), second] },
      part: { [MESSAGE_ID]: [textPart(fence('root = Stack([missingThing])'))], msg_2: [secondPart] },
    });
    await flushUiBlockRepairReports();
    expect(admitted).toHaveLength(2);
    expect(admitted[1].metadata).toMatchObject({ messageID: "msg_2" });
  });

  test("does not report into a subagent session", async () => {
    seed(fence('root = Stack([missingThing])'));
    const { useGlobalSessionsStore } = await import("@/stores/useGlobalSessionsStore");
    useGlobalSessionsStore.getState().applySnapshot([
      { id: SESSION_ID, directory: DIRECTORY, parentID: "ses_parent" } as never,
    ], []);
    stop = startUiBlockRepairReports(manager);
    settle();
    await flushUiBlockRepairReports();
    expect(admitted).toHaveLength(0);
  });

  test("records nothing for a reply that drew", async () => {
    seed(fence('root = Stack([Text("ok")])'));
    stop = startUiBlockRepairReports(manager);
    settle();
    await flushUiBlockRepairReports();
    expect(admitted).toHaveLength(0);
  });

  test("waits for the extension catalog instead of reporting unknown names", async () => {
    useGuestsStore.setState({ status: "loading", guests: [] });
    seed(fence('root = Stack([missingThing])'));
    stop = startUiBlockRepairReports(manager);
    settle();
    await flushUiBlockRepairReports();
    expect(admitted).toHaveLength(0);

    useGuestsStore.setState({ status: "ready", guests: [] });
    await flushUiBlockRepairReports();
    expect(admitted).toHaveLength(1);
  });
});
