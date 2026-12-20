import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import type { Message, Part, SessionStatus } from "@/lib/opencode/model";
import { useGuestsStore } from "@/lib/guests/store";
import { opencodeClient } from "@/lib/opencode/client";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { ChildStoreManager } from "./child-store";
import { useGlobalSessionStatusStore } from "./global-session-status";
import { flushUiBlockRepairReports, startUiBlockRepairReports, uiBlockRepairReportId } from "./ui-block-repair-report";
import { findInvalidReplyBlocks } from "@/components/chat/uiBlocks/replyBlocks";
import { NO_EXTENSION_BLOCKS } from "@/components/chat/uiBlocks/catalog";

const DIRECTORY = "/work/project";
const SESSION_ID = "ses_1";
const MESSAGE_ID = "msg_1";

const assistantMessage = (id = MESSAGE_ID, completed = false): Message => ({
  id, sessionID: SESSION_ID, role: "assistant",
  time: completed ? { created: 1, completed: 2 } : { created: 1 },
}) as Message;

const textPart = (text: string, messageID = MESSAGE_ID): Part => ({
  id: `prt_${messageID}`, sessionID: SESSION_ID, messageID, type: "text", text,
}) as Part;

const fence = (program: string) => `Before.\n\n\`\`\`openui-lang\n${program}\n\`\`\`\n\nAfter.`;
const INVALID = fence('root = Stack([missingThing])');

describe("findInvalidReplyBlocks", () => {
  test("reports blocks that drew nothing and leaves drawn blocks alone", () => {
    expect(findInvalidReplyBlocks(INVALID, NO_EXTENSION_BLOCKS)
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

  const seed = (entries: Array<{ message: Message; text: string }>) => {
    const store = manager.ensureChild(DIRECTORY, { bootstrap: false });
    store.setState({
      message: { [SESSION_ID]: entries.map((entry) => entry.message) },
      part: Object.fromEntries(entries.map((entry) => [entry.message.id, [textPart(entry.text, entry.message.id)]])),
    });
    return store;
  };

  const activate = () => {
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
    stop = startUiBlockRepairReports(manager);
    seed([{ message: assistantMessage(), text: INVALID }]);
    activate();
    seed([{ message: assistantMessage(MESSAGE_ID, true), text: INVALID }]);
    settle();
    await flushUiBlockRepairReports();
    expect(admitted).toHaveLength(1);
    const [call] = admitted;
    expect(call.sessionID).toBe(SESSION_ID);
    expect(call.id).toBe(uiBlockRepairReportId(SESSION_ID, MESSAGE_ID));
    expect(call.text).toContain("Undefined names: missingThing");
    expect(call.metadata).toMatchObject({ source: "openchamber-ui-block-report", messageID: MESSAGE_ID });
    expect(call.description).toBeUndefined();

    activate();
    settle();
    await flushUiBlockRepairReports();
    expect(admitted).toHaveLength(1);
  });

  test("does not report history that settled before the turn started", async () => {
    seed([{ message: assistantMessage("msg_old", true), text: INVALID }]);
    stop = startUiBlockRepairReports(manager);
    activate();
    settle();
    await flushUiBlockRepairReports();
    expect(admitted).toHaveLength(0);

    seed([
      { message: assistantMessage("msg_old", true), text: INVALID },
      { message: assistantMessage("msg_new"), text: INVALID },
    ]);
    activate();
    seed([
      { message: assistantMessage("msg_old", true), text: INVALID },
      { message: assistantMessage("msg_new", true), text: INVALID },
    ]);
    settle();
    await flushUiBlockRepairReports();
    expect(admitted).toHaveLength(1);
    expect(admitted[0].metadata).toMatchObject({ messageID: "msg_new" });
  });

  test("processes a settle whose message lands after the idle publish", async () => {
    const store = manager.ensureChild(DIRECTORY, { bootstrap: false });
    stop = startUiBlockRepairReports(manager);
    activate();
    settle();
    await flushUiBlockRepairReports();
    expect(admitted).toHaveLength(0);

    store.setState({
      message: { [SESSION_ID]: [assistantMessage(MESSAGE_ID, true)] },
      part: { [MESSAGE_ID]: [textPart(INVALID)] },
    });
    await flushUiBlockRepairReports();
    expect(admitted).toHaveLength(1);
  });

  test("checks a late final step that lands after intermediate steps settled", async () => {
    stop = startUiBlockRepairReports(manager);
    activate();
    seed([{ message: assistantMessage(), text: INVALID }]);
    seed([{ message: assistantMessage(MESSAGE_ID, true), text: INVALID }]);
    settle();
    await flushUiBlockRepairReports();
    expect(admitted).toHaveLength(1);

    seed([
      { message: assistantMessage(MESSAGE_ID, true), text: INVALID },
      { message: assistantMessage("msg_2"), text: INVALID },
    ]);
    activate();
    seed([
      { message: assistantMessage(MESSAGE_ID, true), text: INVALID },
      { message: assistantMessage("msg_2", true), text: INVALID },
    ]);
    settle();
    await flushUiBlockRepairReports();
    expect(admitted).toHaveLength(2);
    expect(admitted[1].metadata).toMatchObject({ messageID: "msg_2" });
  });

  test("resolves the directory from the global record when the status entry is gone", async () => {
    stop = startUiBlockRepairReports(manager);
    activate();
    seed([{ message: assistantMessage(), text: INVALID }]);
    useGlobalSessionsStore.getState().applySnapshot([
      { id: SESSION_ID, directory: DIRECTORY } as never,
    ], []);
    useGlobalSessionStatusStore.setState({ statusById: new Map() });
    seed([{ message: assistantMessage(MESSAGE_ID, true), text: INVALID }]);
    settle();
    await flushUiBlockRepairReports();
    expect(admitted).toHaveLength(1);
  });

  test("does not report into a subagent session", async () => {
    stop = startUiBlockRepairReports(manager);
    activate();
    seed([{ message: assistantMessage(), text: INVALID }]);
    useGlobalSessionsStore.getState().applySnapshot([
      { id: SESSION_ID, directory: DIRECTORY, parentID: "ses_parent" } as never,
    ], []);
    seed([{ message: assistantMessage(MESSAGE_ID, true), text: INVALID }]);
    settle();
    await flushUiBlockRepairReports();
    expect(admitted).toHaveLength(0);
  });

  test("records nothing for a reply that drew", async () => {
    stop = startUiBlockRepairReports(manager);
    activate();
    seed([{ message: assistantMessage(), text: fence('root = Stack([Text("ok")])') }]);
    seed([{ message: assistantMessage(MESSAGE_ID, true), text: fence('root = Stack([Text("ok")])') }]);
    settle();
    await flushUiBlockRepairReports();
    expect(admitted).toHaveLength(0);
  });

  test("waits for the extension catalog instead of reporting unknown names", async () => {
    useGuestsStore.setState({ status: "loading", guests: [] });
    stop = startUiBlockRepairReports(manager);
    activate();
    seed([{ message: assistantMessage(), text: INVALID }]);
    seed([{ message: assistantMessage(MESSAGE_ID, true), text: INVALID }]);
    settle();
    await flushUiBlockRepairReports();
    expect(admitted).toHaveLength(0);

    useGuestsStore.setState({ status: "ready", guests: [] });
    await flushUiBlockRepairReports();
    expect(admitted).toHaveLength(1);
  });
});
