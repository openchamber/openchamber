import { expect, open, test } from "nsh/test";

import { probeCount } from "../../helpers/open-unit";

test("registers the native handle, renders updated keyed rows and reports the live edge", async () => {
  const app = await open("./useTranscriptList.app.tsx");
  await app.waitUntil(() => probeCount(app, "list:first:true") === 1);
  await app.waitFor("id:row-1");
  await app.press("id:inspect");
  expect(probeCount(app, "rows:8")).toBe(1);
  await app.press("id:append");
  await app.press("id:inspect");
  expect(probeCount(app, "rows:9")).toBe(1);
  await app.press("id:end");
  await app.waitFor("id:row-9");
  await app.waitUntil(() => probeCount(app, "end:true") === 1);
  await app.waitUntil(() => probeCount(app, "metrics:32:24") > 0);
});

test("replacing the transcript scope unregisters the old handle", async () => {
  const app = await open("./useTranscriptList.app.tsx");
  await app.waitUntil(() => probeCount(app, "list:first:true") === 1);
  await app.press("id:switch");
  await app.waitUntil(() => probeCount(app, "list:second:true") === 1);
  expect(probeCount(app, "list:first:false")).toBe(1);
});
