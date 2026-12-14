import { expect, open, test } from "nsh/test";

import { probeCount } from "../../helpers/open-unit";

test("opening puts the caret at the end, and reopening uses the latest saved comment", async () => {
  const app = await open("./useQuoteCommentEditor.app.tsx");
  await app.press("id:open");
  await app.waitFor("id:draft");
  await app.keyboard.press("x");
  expect(app.value("id:draft")).toBe("Original notex");
  await app.press("id:replace");
  expect(app.value("id:draft")).toBe("Original notex");
  await app.press("id:close");
  expect(probeCount(app, "discard:fixture:quote")).toBe(1);
  await app.press("id:open");
  expect(app.value("id:draft")).toBe("New source");
  expect(probeCount(app, "discard:fixture:quote")).toBe(1);
});

test("wrapped text caps the field height and keeps the stacked row until the draft is empty", async () => {
  const app = await open("./useQuoteCommentEditor.app.tsx");
  await app.press("id:open");
  await app.press("id:wrap");
  expect(app.shows("text:120:true:false")).toBe(true);
  await app.press("id:unwrap");
  expect(app.shows("text:32:true:false")).toBe(true);
  await app.press("id:record");
  expect(app.shows("text:32:true:true")).toBe(true);
  await app.press("id:clear");
  expect(app.shows("text:32:false:true")).toBe(true);
});
