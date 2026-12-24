import "../../src/host/install";
import { beforeEach, expect, test } from "nsh/test";

import { createChatDraftIdentity, workDraftComposerKey } from "@/lib/chatDraftPersistence";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useSessionDraftsStore } from "@/stores/useSessionDraftsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { publishSessionDrafts } from "../../src/app/composer/session-draft-publishing";
import { createLiveDrafts } from "../../src/chat/live-drafts";

const calls: string[] = [];
let settle: ReturnType<typeof publishSessionDrafts>["settled"];
const identity = (id: string, directory: string) => createChatDraftIdentity(getRuntimeKey(), directory, workDraftComposerKey(id));
const show = (workDraftId: string, lead = false) => useSessionUIStore.setState((state) => ({
  newSessionDraft: { ...state.newSessionDraft, open: true, target: "project", workDraftId, selectedProjectId: "p1", lead },
}));

beforeEach(() => {
  calls.length = 0;
  useSessionDraftsStore.setState({
    drafts: [],
    runtimeKey: getRuntimeKey(),
    save: async (id, { directory, projectId, lead, text, attachments }) => {
      calls.push(`save ${id} ${directory} ${projectId} ${lead ? "lead " : ""}${text}${attachments.map((file) => ` +${file.filename}:${file.draftAttachmentId ?? file.dataUrl}`).join("")}`);
    },
    discard: async (id) => { calls.push(`discard ${id}`); },
  });
});

const start = (id: string, directory = "/work/app") => {
  const drafts = createLiveDrafts();
  settle = publishSessionDrafts(drafts).settled;
  show(id);
  drafts.bind("a", identity(id, directory));
  return drafts;
};

test("a typed draft is saved once with its project, and an emptied one is removed", async () => {
  const drafts = start("one");
  drafts.edit("a", "Fix the", []);
  drafts.edit("a", "Fix the list", []);
  drafts.flush("a");
  drafts.edit("a", "Fix the list", []);
  drafts.flush("a");
  await settle();
  expect(calls).toEqual(["save one /work/app p1 Fix the list"]);
  drafts.edit("a", "", []);
  drafts.flush("a");
  await settle();
  expect(calls.slice(1)).toEqual(["discard one"]);
});

test("a draft that never had text removes nothing", async () => {
  const drafts = start("two");
  drafts.edit("a", "", []);
  drafts.flush("a");
  await settle();
  expect(calls).toEqual([]);
});

test("sending removes the draft and a failed send saves it again", async () => {
  const drafts = start("three");
  drafts.edit("a", "Send me", []);
  drafts.flush("a");
  const token = drafts.sent("a")!;
  await settle();
  drafts.failed("a", { text: "Send me", attachments: [] }, null, token);
  await settle();
  expect(calls).toEqual(["save three /work/app p1 Send me", "discard three", "save three /work/app p1 Send me"]);
});

test("a draft moved to another folder is saved there and not removed", async () => {
  const drafts = start("four");
  drafts.edit("a", "Move me", []);
  drafts.flush("a");
  drafts.bind("b", identity("four", "/work/other"));
  drafts.move("a", "b");
  await settle();
  expect(calls).toEqual(["save four /work/app p1 Move me", "save four /work/other p1 Move me"]);
});

test("choosing Lead saves the draft again without another keystroke", async () => {
  const drafts = start("five");
  drafts.edit("a", "Lead this", []);
  drafts.flush("a");
  show("five", true);
  await settle();
  expect(calls).toEqual(["save five /work/app p1 Lead this", "save five /work/app p1 lead Lead this"]);
});

test("files go with the draft: a new one with its bytes, a stored one under its own id", async () => {
  const drafts = start("six");
  drafts.edit("a", "[a.txt] [b.png]", [
    { id: 1, filename: "a.txt", mimeType: "text/plain", size: 2, source: "paste", file: new File(["hi"], "a.txt", { type: "text/plain" }) },
    { id: 2, filename: "b.png", mimeType: "image/png", size: 0, source: "pick", restoredFile: { url: "data:image/png;base64,AA==", filename: "b.png", draftAttachmentId: "stored-1" } },
  ]);
  drafts.flush("a");
  await settle();
  expect(calls).toEqual(["save six /work/app p1 [a.txt] [b.png] +a.txt:data:text/plain;base64,aGk= +b.png:stored-1"]);
});

const stored = (id: string, files: string[]) => useSessionDraftsStore.setState({
  drafts: [{
    id, directory: "/work/app", projectId: "p1", text: "Kept", mentions: [], createdAt: 1, updatedAt: 1,
    attachments: files.map((file) => ({ id: file, filename: file, mimeType: "text/plain", size: 1, kind: "data" as const })),
  }],
});

test("emptying a listed draft that was only shown removes it", async () => {
  stored("seven", []);
  const drafts = start("seven");
  drafts.edit("a", "", []);
  drafts.flush("a");
  await settle();
  expect(calls).toEqual(["discard seven"]);
});

test("emptying a draft whose stored file has not loaded saves it without text", async () => {
  stored("eight", ["late.txt"]);
  const drafts = start("eight");
  drafts.edit("a", "Kept", []);
  drafts.flush("a");
  drafts.edit("a", "", []);
  drafts.flush("a");
  await settle();
  expect(calls).toEqual(["save eight /work/app p1 Kept", "save eight /work/app p1 "]);
});

test("a renamed stored file is saved under the name its text cites, and a file saved on send keeps its type", async () => {
  const drafts = start("nine");
  drafts.edit("a", "[a-2.txt] [c.csv]", [
    { id: 3, filename: "a-2.txt", mimeType: "text/plain", size: 0, source: "pick", restoredFile: { url: "data:text/plain;base64,aGk=", filename: "a.txt", draftAttachmentId: "stored-2" } },
    { id: 4, filename: "c.csv", mimeType: "text/csv", size: 2, source: "pick", saveOnSend: true, file: new File(["hi"], "c.csv", { type: "text/csv" }) },
  ]);
  drafts.flush("a");
  await settle();
  expect(calls).toEqual(["save nine /work/app p1 [a-2.txt] [c.csv] +a-2.txt:stored-2 +c.csv:data:text/csv;base64,aGk="]);
});
