import { describe, expect, test } from "bun:test";
import * as m from "@/stores/messageQueueAttachments";

// The File each composer file carries is recorded by its name, type and size. Bun gives a File
// built from a string the type text/plain;charset=utf-8; browsers and NSH keep text/plain.
const fileOf = (attached) => {
  const { file, ...rest } = attached;
  return { ...rest, file: { name: file.name, type: file.type.replace(/;charset=utf-8$/i, ""), size: file.size } };
};
const base = { id: "a1", filename: "note.txt", mimeType: "text/plain", size: 5, source: "local" };

describe("stores/messageQueueAttachments", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });
  test("the server attachment schema", () => {
    const check = (value) => {
      const parsed = m.serverAttachmentSchema.safeParse(value);
      return parsed.success ? parsed.data : parsed.error.issues.map((issue) => [issue.path.join("."), issue.code]);
    };
    expect([
      check(base),
      check({ ...base, serverPath: "/s", agentPath: "/a", dataUrl: "data:,x", original: { mimeType: "image/png", dataUrl: "data:,y", saveOnSend: true }, extra: 1 }),
      check({ ...base, source: "cloud" }),
      check({ id: 1 }),
    ]);
  });
  test("stored attachments become composer files", () => {
    expect([
      fileOf(m.toAttachedFile({ ...base, dataUrl: "data:text/plain;base64,aGVsbG8=" })),
      fileOf(m.toAttachedFile({ ...base, dataUrl: "data:text/plain,h%C3%A9llo" })),
      fileOf(m.toAttachedFile({ ...base })),
      fileOf(m.toAttachedFile({ ...base, dataUrl: "not-a-data-url" })),
      fileOf(m.toAttachedFile({ ...base, dataUrl: "data:text/plain;base64,%%%" })),
      fileOf(m.toAttachedFile({ ...base, source: "server", serverPath: "/srv/a", original: { mimeType: "image/png", dataUrl: "data:image/png;base64,AAE=" } })),
    ]);
  });
  test("legacy path notes keep their media type", () => {
    const pathNote = { ...base, serverPath: "/work/a.txt", agentPath: "/work/a.txt", dataUrl: "data:text/plain;base64,L3dvcmsvYS50eHQ=" };
    expect([
      fileOf(m.toAttachedFile(pathNote)),
      fileOf(m.toAttachedFile({ ...pathNote, serverPath: "/other" })),
      fileOf(m.toAttachedFile({ ...pathNote, source: "server" })),
    ]);
  });
  test("the original comes back, held for saving when it was", () => {
    const sent = m.toAttachedFile({ ...base, serverPath: "/s", agentPath: "/a", dataUrl: "data:,ref", original: { mimeType: "image/png", dataUrl: "data:image/png;base64,AAEC" } });
    expect(fileOf(m.withOriginalAttachment(sent)));
    expect(fileOf(m.withOriginalAttachment({ ...sent, original: { ...sent.original, saveOnSend: true } })));
    const plain = m.toAttachedFile({ ...base, dataUrl: "data:,x" });
    expect(m.withOriginalAttachment(plain) === plain);
  });
  test("composer files go back to the server form", () => {
    const attached = m.toAttachedFile({ ...base, serverPath: "/s", agentPath: "/a", dataUrl: "data:,x", original: { mimeType: "image/png", dataUrl: "data:,y" } });
    expect([m.toServerAttachment(attached), m.toServerAttachment(m.toAttachedFile({ ...base, dataUrl: "data:,x" }))]);
  });
});
