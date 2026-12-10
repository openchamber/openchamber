import { expect, test } from "nsh/test";
import { editorSource } from "../../src/ui/code-mirror-editor/editor.states";
import { openUnit, probeCount } from "../helpers/open-unit";

test("detaching and reopening keeps the editor, and read-only rejects an editing command", async () => {
  const app = await openUnit("code-mirror-editor");
  await app.press("label:Detach");
  expect(app.shows("id:editor")).toBe(false);
  await app.press("label:Detach");
  expect(app.shows("id:editor")).toBe(true);
  expect(probeCount(app, "ready")).toBe(1);
  expect(probeCount(app, "destroy")).toBe(0);
  await app.press("label:Read only");
  await app.press("label:Insert");
  expect(probeCount(app, `value:${editorSource.length + 1}`)).toBe(0);
  await app.press("label:Read only");
  await app.press("label:Insert");
  expect(probeCount(app, `value:${editorSource.length + 1}`)).toBe(1);
});
