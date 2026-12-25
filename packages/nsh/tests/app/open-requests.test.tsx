import { expect, open, test } from "nsh/test";

const NO_BROWSER = "There is no browser here to open the page in.";
const MACHINE = "/nodes/abcdef012345/srv/beta";

test("a file somebody asks to show opens beside the chat", async () => {
  const app = await open("./open-requests-app.tsx");
  await app.press("id:file");
  await app.waitFor("text:tab:/work/alpha file /work/alpha/notes.md");
});

test("a page nobody can see here is refused, not reported as opened", async () => {
  const app = await open("./open-requests-app.tsx");
  await app.press("id:page");
  await app.waitFor(`text:answer:page ${NO_BROWSER}`);
  await app.waitFor("text:tabs:0");
});

test("the machine of the open session shows its file and plan here and is told that a page did not open", async () => {
  const app = await open("./open-requests-app.tsx");
  await app.press("id:machine");
  await app.waitFor(`text:tab:${MACHINE} file ${MACHINE}/report.md`);
  await app.waitFor("text:plan:# Machine plan");
  await app.waitFor(`text:answer:machine-page ${NO_BROWSER}`);
  expect(app.texts().some((text) => text.includes("other.md"))).toBe(false);
});

test("the panel window keeps the machine's plan and leaves opening to its owner", async () => {
  const app = await open("./open-requests-app.tsx", { host: { params: { page: "panel" } } });
  await app.press("id:machine");
  await app.waitFor("text:plan:# Machine plan");
  await app.press("id:file");
  await app.press("id:page");
  expect(app.count("text:tabs:0")).toBe(1);
  expect(app.texts().some((text) => text.startsWith("answer:"))).toBe(false);
});
