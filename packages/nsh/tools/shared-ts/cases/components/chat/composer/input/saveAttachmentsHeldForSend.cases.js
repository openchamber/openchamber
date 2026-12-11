import { describe, expect, test } from "bun:test";
import * as m from "@/components/chat/composer/input/saveAttachmentsHeldForSend";
import { useInputStore } from "@/sync/input-store";

const translator = () => {
  const calls = [];
  const t = (key, vars) => {
    calls.push(vars === undefined ? [key] : [key, vars]);
    return vars === undefined ? key : `${key} ${JSON.stringify(vars)}`;
  };
  return { t, calls };
};
const file = (id, extra = {}) => ({ id, filename: `${id}.png`, mimeType: "image/png", size: 3, source: "local", dataUrl: "data:image/png;base64,AAA=", ...extra });
const target = { runtimeKey: "runtime-a", directory: "/work/repo", sessionId: "s1" };

describe("saveAttachmentsHeldForSend", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });
  test("nothing held to save", async () => {
    const { t, calls } = translator();
    expect([await m.saveAttachmentsHeldForSend(null, "/work/repo", [], t), await m.saveAttachmentsHeldForSend(target, undefined, [file("a"), file("b")], t), calls]);
  });
  test("held files no longer in the composer leave the outcome to the draft in view", async () => {
    const { t, calls } = translator();
    const start = useInputStore.getState().attachmentDraftKey;
    expect([
      start,
      await m.saveAttachmentsHeldForSend(null, "/work/repo", [file("a", { saveOnSend: true })], t),
      await m.saveAttachmentsHeldForSend(target, "/work/repo", [file("b", { saveCopyOnSend: true })], t),
      calls,
    ]);
  });
});
