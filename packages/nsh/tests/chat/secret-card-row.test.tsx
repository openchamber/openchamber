import { expect, open, test } from "nsh/test";

const CARD = "id:shown-card-call";
type App = Awaited<ReturnType<typeof open>>;
const answers = (app: App) => {
  const bodies: string[] = JSON.parse(app.texts().find((text) => text.startsWith("sent "))?.slice(5) ?? "[]");
  return bodies.map((body) => JSON.parse(body));
};
const openCard = (kind: string, params: Record<string, string> = {}) =>
  open("./secret-card-row-app.tsx", { platform: "macos", width: 900, height: 700, host: { params: { kind, ...params } } });

test("a typed secret and its shown state outlast an update of the call, and Save sends it once", async () => {
  const app = await openCard("request");
  await app.waitFor(`${CARD}-input`);
  await app.type(`${CARD}-input`, "typed-value");
  await app.press(`${CARD}-reveal`);
  await app.press("id:update");
  expect(app.value(`${CARD}-input`)).toBe("typed-value");
  expect(app.accessibility(`${CARD}-reveal`)?.pressed).toBe("true");
  expect(app.texts().filter((text) => text.startsWith("waited "))).toEqual(["waited call"]);
  await app.press(`${CARD}-submit`);
  await app.waitFor(`${CARD}-input`, { state: "gone" });
  expect(answers(app)).toEqual([{ sessionId: "ses_cards", callId: "call_1", value: "typed-value" }]);
});

test("a refused answer keeps the value and shows the server's message", async () => {
  const app = await openCard("request", { refuse: "true" });
  await app.waitFor(`${CARD}-input`);
  await app.type(`${CARD}-input`, "typed-value");
  await app.press(`${CARD}-submit`);
  await app.waitUntil(() => app.texts().includes("The card is no longer open"));
  expect(app.value(`${CARD}-input`)).toBe("typed-value");
  await app.press("id:accept");
  await app.press(`${CARD}-decline`);
  await app.waitFor(`${CARD}-input`, { state: "gone" });
  expect(answers(app)[1]).toEqual({ sessionId: "ses_cards", callId: "call_1", declined: true });
});

test("the run card keeps its field while the call updates and sends the values", async () => {
  const app = await openCard("run");
  await app.waitFor(`${CARD}-PHOTO_KEY-input`);
  await app.type(`${CARD}-PHOTO_KEY-input`, "typed-value");
  await app.press(`${CARD}-PHOTO_KEY-reveal`);
  await app.press("id:update");
  expect(app.value(`${CARD}-PHOTO_KEY-input`)).toBe("typed-value");
  expect(app.accessibility(`${CARD}-PHOTO_KEY-reveal`)?.pressed).toBe("true");
  await app.press(`${CARD}-submit`);
  await app.waitUntil(() => answers(app).length === 1);
  expect(answers(app)).toEqual([{
    sessionId: "ses_cards", callId: "call_1", values: { PHOTO_KEY: "typed-value" }, remember: [], save: [], saveGlobally: [], saved: [],
  }]);
});

test("the forget card lists the saved names and confirms them", async () => {
  const app = await openCard("forget");
  await app.waitFor(`${CARD}-submit`);
  expect(app.texts()).toContain("PHOTO_KEY");
  await app.press(`${CARD}-submit`);
  await app.waitUntil(() => answers(app).length === 1);
  expect(answers(app)).toEqual([{
    sessionId: "ses_cards", callId: "call_1", values: {}, remember: [], save: [], saveGlobally: [], saved: ["PHOTO_KEY"],
  }]);
});
