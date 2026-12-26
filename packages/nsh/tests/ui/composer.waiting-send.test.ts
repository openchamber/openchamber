import { expect, test } from "nsh/test";

import { useUIStore } from "@/stores/useUIStore";

import "../../src/host/install";
import { createEditorFiles, type DraftLanguage } from "../../src/ui/composer/editor-files";

const document = () => {
  const file = new File(["not a real document"], "plan.docx");
  return { name: file.name, mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", size: file.size, file };
};

type Edit = (action: () => "changes" | "done") => void;

const editorFiles = (edit: Edit = (action) => { action(); }, text = () => "", language?: DraftLanguage) => createEditorFiles({
  text,
  selection: () => ({ start: 0, end: 0 }),
  attachments: () => [],
  addAttachments: () => undefined,
  edit,
  write: () => undefined,
  focus: () => undefined,
  draftGuard: () => () => true,
  shell: () => false,
  textOnly: () => false,
  imageSaveMode: () => "attach",
  setNotice: () => undefined,
  onChoice: () => undefined,
  language: () => language,
  showLinkChip: () => undefined,
});

const sendAfterReading = async (hooks: { asked?: (drop: () => void) => void; beforeEdit?: (index: number, drop: () => void) => void }) => {
  let sent = false;
  let edits = 0;
  await new Promise<void>((resolve) => {
    const files = editorFiles((action) => {
      hooks.beforeEdit?.(edits, files.dropWaitingSend);
      edits += 1;
      if (action() === "done") resolve();
    });
    files.attach([document()]);
    expect(files.afterReading(() => { sent = true; })).toBe(true);
    hooks.asked?.(files.dropWaitingSend);
  });
  return { sent, edits };
};

test("a send waits for a document still being read, and a draft that moved to another project drops it", async () => {
  useUIStore.setState({ documentAttachBehavior: "attach" });
  expect((await sendAfterReading({})).sent).toBe(true);
  expect((await sendAfterReading({ asked: (drop) => drop() })).sent).toBe(false);
});

test("a project picked while the read document's edits are queued still drops the send", async () => {
  useUIStore.setState({ documentAttachBehavior: "attach" });
  const { edits } = await sendAfterReading({});
  const moved = await sendAfterReading({ beforeEdit: (index, drop) => { if (index === edits - 1) drop(); } });
  expect(moved).toEqual({ sent: false, edits });
});

test("a document the user is asked about stays offered until the answer", () => {
  useUIStore.setState({ documentAttachBehavior: "ask" });
  const files = editorFiles();
  files.attach([document()]);
  expect(files.offered()).toBe(true);
  expect(files.afterReading(() => undefined)).toBe(false);
});

test("a pasted link being read holds only a send whose text holds the link", async () => {
  let draft = "";
  let answer = () => {};
  const link = "https://github.com/acme/app/issues/21";
  const files = editorFiles((action) => { action(); }, () => draft, {
    onText: () => undefined, sessionLinkFor: async () => null, isReferenceLink: () => true,
    readPastedLinks: () => ({ links: [link], done: new Promise((resolve) => { answer = resolve; }) }),
  });
  files.onPaste({ type: "paste", text: link, files: [], uris: [], tooLarge: [] });
  draft = "hi";
  expect(files.afterReading(() => undefined)).toBe(false);
  draft = `see ${link}`;
  const sent = new Promise<void>((resolve) => { expect(files.afterReading(resolve)).toBe(true); });
  answer();
  await sent;
  expect(files.afterReading(() => undefined)).toBe(false);
});
