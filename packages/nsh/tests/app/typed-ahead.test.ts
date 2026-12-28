import "../../src/host/install";

import { describe, expect, test } from "nsh/test";

import { createPlaces, saveInChat, saveInDraft, textOf } from "../../src/app/composer/typed-ahead";
import { setComposerKeyRedirect } from "../../src/app/composer/composer-key-redirect";
import { readChatDraft, writeChatDraft } from "@/lib/chatDraftPersistence";
import { useSessionDraftsStore } from "@/stores/useSessionDraftsStore";
import { useInputStore } from "@/sync/input-store";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { getRuntimeKey, switchRuntimeEndpoint } from "../../src/state/runtime-switch";
import { strokeOf, type Stroke } from "../../src/web/page/start/strokes";

const key = (name: string): Stroke => ({ key: name, code: "", shift: false });
const keys = (text: string) => [...text].map(key);

const pressed = (name: string, held: Partial<Record<"ctrlKey" | "altKey" | "metaKey" | "isComposing", boolean>> & { getModifierState?: () => boolean } = {}, apple = false) =>
  // SAFETY: strokeOf reads the key and its modifiers only.
  strokeOf({ key: name, code: "", shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, isComposing: false, ...held } as Parameters<typeof strokeOf>[0], apple)?.key ?? null;

describe("text typed before its field", () => {
  test("Backspace takes back the last character, also of a pasted text, and never more than there is", () => {
    expect(textOf([key("Backspace"), ...keys("abc"), key("Backspace"), key("d")])).toBe("abd");
    expect(textOf([{ ...key("one 👍"), pasted: true }, key("Backspace"), key("!")])).toBe("one !");
  });

  test("keys that write nothing leave the text as it is", () => {
    expect(textOf([...keys("a b"), key("ArrowLeft"), key("Enter"), key("Escape")])).toBe("a b");
  });

  test("a shortcut, a composed character and a bare modifier are not kept", () => {
    expect([pressed("a"), pressed("é"), pressed("Enter"), pressed("Escape")]).toEqual(["a", "é", "Enter", "Escape"]);
    expect([pressed("a", { ctrlKey: true }), pressed("a", { metaKey: true }), pressed("a", { altKey: true }), pressed("a", { isComposing: true })]).toEqual([null, null, null, null]);
    expect([pressed("ą", { altKey: true }, true), pressed("@", { ctrlKey: true, altKey: true, getModifierState: () => true })]).toEqual(["ą", "@"]);
    expect([pressed("Shift"), pressed("Tab"), pressed("F5"), pressed("Dead")]).toEqual([null, null, null, null]);
  });
});

describe("where typed text belongs", () => {
  const store = () => useSessionUIStore.getState();

  test("an automatic draft stands in for the chat to come, a draft the reader opened is a place of its own", () => {
    const places = createPlaces();
    store().openNewSessionDraft({ automatic: true });
    const first = places.now();
    expect(first.kind).toBe("chat");
    expect(places.isGone(first)).toBe(false);

    store().openNewSessionDraft();
    const own = places.now();
    expect(own.kind).toBe("draft");
    expect([places.isGone(first), places.isGone(own)]).toEqual([true, false]);

    store().openNewSessionDraft();
    expect(places.isGone(own)).toBe(true);
    places.stop();
  });

  test("text for a project's new chat is saved there once another chat is shown", () => {
    const rows: string[] = [];
    useSessionDraftsStore.setState({ drafts: [], save: async (id, { directory, projectId, text }) => { rows.push(`${id} ${directory} ${projectId} ${text}`); } });
    const places = createPlaces();
    store().openNewSessionDraft({ target: "project", directoryOverride: "/repo" });
    useSessionUIStore.setState((state) => ({ newSessionDraft: { ...state.newSessionDraft, selectedProjectId: "p1" } }));
    const first = places.now();
    const { workDraftId } = store().newSessionDraft;
    if (first.kind !== "draft") throw new Error("no draft");
    expect(saveInDraft(first.saves, "hello")).toBe(false);

    store().openNewSessionDraft({ target: "project", directoryOverride: "/repo" });
    const second = places.now();
    if (second.kind !== "draft") throw new Error("no draft");
    expect(places.isGone(first)).toBe(true);
    expect(saveInDraft(first.saves, "hello")).toBe(true);
    expect([readChatDraft(first.saves?.identity ?? null).text, readChatDraft(second.saves?.identity ?? null).text]).toEqual(["hello", ""]);
    expect(rows).toEqual([`${workDraftId} /repo p1 hello`]);
    places.stop();
  });

  const ownDraft = (projectId: string) => {
    store().openNewSessionDraft({ target: "project", directoryOverride: "/repo" });
    useSessionUIStore.setState((state) => ({ newSessionDraft: { ...state.newSessionDraft, selectedProjectId: projectId } }));
  };
  const rowOf = (id: string, text: string) => ({ id, directory: "/repo", projectId: "p1", text, mentions: [], attachments: [], createdAt: 1, updatedAt: 1 });

  test("text goes behind the draft's row as another device left it, not behind older text kept here", () => {
    const rows: string[] = [];
    useSessionDraftsStore.setState({ drafts: [], save: async (_id, { text }) => { rows.push(text); } });
    const places = createPlaces();
    ownDraft("p1");
    const place = places.now();
    const id = store().newSessionDraft.workDraftId;
    if (place.kind !== "draft" || !place.saves || !id) throw new Error("no draft");
    writeChatDraft(place.saves.identity, "old", []);
    const show = (text: string) => useSessionDraftsStore.setState({ runtimeKey: getRuntimeKey(), drafts: [rowOf(id, text)] });
    show("newer ");
    ownDraft("p1");
    useInputStore.setState({ pendingComposerRestore: { target: place.saves.identity, text: "newer ", files: [] } });
    saveInDraft(place.saves, "a");
    saveInDraft(place.saves, "b");
    expect(useInputStore.getState().pendingComposerRestore?.text).toBe("newer ab");
    useInputStore.setState({ pendingComposerRestore: null });
    show("newer ab, edited ");
    saveInDraft(place.saves, "c");
    expect(rows).toEqual(["newer a", "newer ab", "newer ab, edited c"]);
    expect(readChatDraft(place.saves.identity).text).toBe("newer ab, edited c");
    places.stop();
  });

  const home = { apiBaseUrl: "http://a.test", runtimeKey: "a" };
  const away = { apiBaseUrl: "http://b.test", runtimeKey: "b" };
  const typedAtHome = (row?: string) => {
    const rows: string[] = [];
    switchRuntimeEndpoint(home);
    useSessionDraftsStore.setState({ runtimeKey: "a", drafts: [], load: async () => undefined, save: async (_id, { text }) => { rows.push(`${getRuntimeKey()} ${text}`); } });
    const places = createPlaces();
    ownDraft("p1");
    const id = store().newSessionDraft.workDraftId;
    if (!id) throw new Error("no draft");
    const show = (text: string) => useSessionDraftsStore.setState({ runtimeKey: getRuntimeKey(), drafts: [rowOf(id, text)] });
    if (row !== undefined) show(row);
    const place = places.now();
    if (place.kind !== "draft" || !place.saves) throw new Error("no draft");
    useInputStore.setState({ pendingComposerRestore: row === undefined ? null : { target: place.saves.identity, text: row, files: [] } });
    store().prepareForRuntimeSwitch();
    switchRuntimeEndpoint(away);
    ownDraft("p2");
    useSessionDraftsStore.setState({ runtimeKey: "b", drafts: [] });
    const saved = [saveInDraft(place.saves, "hel"), saveInDraft(place.saves, "lo")];
    places.stop();
    return { rows, saved, show, identity: place.saves.identity, text: () => readChatDraft(place.saves?.identity ?? null).text };
  };

  test("a new draft of another server gets its row once, when that server is back", async () => {
    const { rows, saved, text } = typedAtHome();
    expect([saved, text(), rows]).toEqual([[true, true], "hello", []]);
    const loaded = Promise.resolve();
    useSessionDraftsStore.setState({ load: () => loaded });
    switchRuntimeEndpoint(home);
    await loaded;
    expect(rows).toEqual(["a hello"]);
  });

  for (const [row, whole] of [[undefined, "hello"], ["there ", "there, edited hello"]] as const) test(`a draft open again on its server gets its row without another edit (row before: ${row})`, async () => {
    const { rows, show, text } = typedAtHome(row);
    const replaced: string[] = [];
    setComposerKeyRedirect({ takes: () => false, wants: () => false, shows: () => "draft", add: () => undefined, replaces: (from, to) => { replaced.push(`${from} > ${to}`); } });
    const loaded = Promise.resolve();
    useSessionDraftsStore.setState({ load: () => loaded });
    switchRuntimeEndpoint(home);
    store().restoreForRuntimeSwitch();
    await loaded;
    if (row !== undefined) show("there, edited ");
    expect([rows, text()]).toEqual([[`a ${whole}`], whole]);
    expect(replaced).toEqual(row === undefined ? [] : [`hello > ${whole}`]);
    setComposerKeyRedirect(null);
  });

  test("a draft that had a row on another server waits until that row is known again", async () => {
    const { rows, show } = typedAtHome("there ");
    const failed = Promise.resolve();
    useSessionDraftsStore.setState({ load: () => failed });
    switchRuntimeEndpoint(home);
    useSessionDraftsStore.setState({ runtimeKey: "a", drafts: [] });
    await failed;
    expect(rows).toEqual([]);
    show("there, edited ");
    show("there, edited ");
    expect(rows).toEqual(["a there, edited hello"]);
  });

  test("text typed over a draft whose own text was not shown yet goes behind that text", () => {
    typedAtHome("there ");
    expect(useInputStore.getState().pendingComposerRestore?.text).toBe("there hello");
    useInputStore.setState({ pendingComposerRestore: null });
  });

  test("text the reader went on with is not added a second time once another chat is open", () => {
    const { rows, show, identity, text } = typedAtHome("there ");
    switchRuntimeEndpoint(home);
    writeChatDraft(identity, "there hello!", []);
    show("there hello!");
    expect([rows, text()]).toEqual([[], "there hello!"]);
  });

  test("text for a chat without a known folder is not taken for saved", () => {
    expect(saveInChat("ses_unknown", "hello")).toBe(false);
  });
});
