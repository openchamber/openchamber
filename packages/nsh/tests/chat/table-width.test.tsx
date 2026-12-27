import { expect, open, test } from "nsh/test";

type App = Awaited<ReturnType<typeof open>>;
const openTable = () => open("./table-width-app.tsx", { width: 1300, height: 1600, host: { params: { fixtures: "tests/fixtures/transcript-small" } } });
/** From the first column's heading to the last one's: as wide as the columns between them. */
const columns = (app: App) => (app.layout("text:Після правки")?.x ?? 0) - (app.layout("text:Випадок")?.x ?? 0);

test("a chat table grows with the interface size and shrinks back", async () => {
  const app = await openTable();
  await app.waitUntil(() => columns(app) > 0);
  const usual = columns(app);
  await app.press("id:size-130");
  await app.waitUntil(() => columns(app) > usual * 1.1);
  await app.press("id:size-100");
  await app.waitUntil(() => columns(app) === usual);
  expect(columns(app)).toBe(usual);
});

test("a chat table squeezed by a narrow column takes its width back", async () => {
  const app = await openTable();
  await app.waitUntil(() => columns(app) > 0);
  const usual = columns(app);
  await app.press("id:narrow");
  await app.waitUntil(() => columns(app) < usual);
  await app.press("id:wide");
  await app.waitUntil(() => columns(app) === usual);
  expect(columns(app)).toBe(usual);
});
