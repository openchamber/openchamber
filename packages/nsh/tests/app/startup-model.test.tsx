import { expect, open, test } from "nsh/test";

const start = async (...presses: string[]) => {
  const app = await open("./startup-model-app.tsx");
  for (const id of presses) await app.press(`id:${id}`);
  return app;
};

test("before the lists load, a chat on another model than the default shows its own, and Return leaves the chat on it", async () => {
  const app = await start("read-record", "open-project");
  await app.waitFor("text:shown:openai-provider/openai-model:review");
  await app.press("id:return");
  await app.waitFor("text:pressed:carries null:null");
  await app.press("id:default-comes-back");
  await app.waitFor("text:shown:openai-provider/openai-model:review");
  expect(app.count("text:saved:none")).toBe(1);
});

test("while the chat's record is not read, neither the default nor an older saved model shows, and Return is refused", async () => {
  const app = await start("save-stale", "open-project", "return");
  await app.waitFor("text:pressed:refused");
  await app.press("id:default-comes-back");
  await app.waitFor("text:shown:null:null");
  await app.press("id:read-record");
  await app.waitFor("text:shown:openai-provider/openai-model:review");
  expect(app.count("text:saved:stale")).toBe(1);
});

test("the default of a chat opened in the project already shown gives way to the chat's own model", async () => {
  const app = await start("return");
  await app.waitFor("text:pressed:refused");
  await app.press("id:read-record");
  await app.waitFor("text:shown:openai-provider/openai-model:review");
});

test("a second chat opened before the lists load never shows the first chat's model", async () => {
  const app = await start("read-record", "open-project");
  await app.waitFor("text:shown:openai-provider/openai-model:review");
  await app.press("id:open-second");
  await app.press("id:return");
  await app.waitFor("text:pressed:refused");
  expect(app.count("text:shown:openai-provider/openai-model:review")).toBe(0);
});

test("a saved model and a reply on another one leave the choice open until the lists load", async () => {
  const app = await start("save-stale", "read-empty-record", "read-reply", "open-project", "default-comes-back");
  await app.waitFor("text:shown:null:null");
  await app.press("id:return");
  await app.waitFor("text:pressed:refused");
  expect(app.count("text:saved:stale")).toBe(1);
});

test("a model picked before the lists load stays, and Return carries it", async () => {
  const app = await start("read-record", "open-project", "models-load", "pick", "return");
  await app.waitFor("text:pressed:carries openai-provider/picked:review");
});

test("an agent picked before the lists load goes out with the model on the button, not with an older saved one", async () => {
  const app = await start("save-stale", "read-record", "open-project", "pick-agent");
  await app.waitFor("text:shown:openai-provider/openai-model:build");
  await app.press("id:return");
  await app.waitFor("text:pressed:carries openai-provider/openai-model:build");
});

test("the chat's own model stays once the lists have loaded", async () => {
  const app = await start("read-record", "open-project", "models-load", "agents-load");
  await app.waitFor("text:saved:openai-model");
  expect(app.count("text:shown:openai-provider/openai-model:review")).toBe(1);
  await app.press("id:return");
  await app.waitFor("text:pressed:carries null:null");
});

test("a chat whose record never comes takes the default after a while instead of refusing for good", async () => {
  const app = await start("open-project", "return");
  await app.waitFor("text:pressed:refused");
  await app.waitFor("text:shown:anthropic/default:null", { timeout: 15_000 });
  await app.press("id:return");
  await app.waitFor("text:pressed:carries null:null");
});

test("an effort picked before the lists load goes out with the model on the button, not with an older saved one", async () => {
  const app = await start("save-stale", "read-record", "open-project");
  await app.waitFor("text:shown:openai-provider/openai-model:review");
  await app.press("id:pick-effort");
  await app.press("id:return");
  await app.waitFor("text:pressed:carries openai-provider/openai-model:review");
  expect(app.count("text:shown:openai-provider/openai-model:review")).toBe(1);
});

test("a followed agent does not keep a chat whose record never comes without a model", async () => {
  const app = await start("open-project", "follow-agent", "return");
  await app.waitFor("text:pressed:refused");
  await app.waitFor("text:shown:anthropic/default:review", { timeout: 15_000 });
});

test("an agent picked while the chat's model is not known never brings the default, and goes out with the chat's own model", async () => {
  const app = await start("open-project", "pick-agent");
  await app.waitFor("text:shown:null:build");
  await app.press("id:return");
  await app.waitFor("text:pressed:refused");
  await app.press("id:read-record");
  await app.waitFor("text:shown:openai-provider/openai-model:build");
  await app.press("id:return");
  await app.waitFor("text:pressed:carries openai-provider/openai-model:build");
});

test("an agent picked after the wait for a record goes out alone and leaves the chat on its model", async () => {
  const app = await start("open-project");
  await app.waitFor("text:shown:anthropic/default:null", { timeout: 15_000 });
  await app.press("id:pick-agent");
  await app.press("id:return");
  await app.waitFor("text:pressed:carries null:build");
});

test("an agent picked again after this window followed it still goes out", async () => {
  const app = await start("open-project", "agent-followed-before");
  await app.waitFor("text:shown:anthropic/default:null", { timeout: 15_000 });
  await app.press("id:pick-agent");
  await app.press("id:return");
  await app.waitFor("text:pressed:carries null:build");
});

const OWN = "text:shown:openai-provider/openai-model:review";
const DEFAULT = "text:shown:other-provider/other-model:review";

/** Every answer of the model list is applied before the next press, so the order is always the same. */
const inOrder = async (...presses: string[]) => {
  const app = await start("default-is-listed", "open-project", "agents-load");
  let lists = 0;
  for (const id of presses) {
    await app.press(`id:${id}`);
    if (!id.startsWith("list-")) continue;
    lists += 1;
    await app.waitFor(`text:lists:${lists}`);
  }
  return app;
};

for (const order of [
  ["list-with", "read-record", "list-without"],
  ["read-record", "list-with", "list-without"],
  ["read-record", "list-with", "list-with", "list-without"],
  ["read-record", "list-without"],
  ["list-without", "read-record"],
  ["read-record", "list-without", "list-without"],
]) {
  test(`a chat whose model is gone shows the default and leaves the pick to the send: ${order.join(", ")}`, async () => {
    const app = await inOrder(...order);
    await app.waitFor(DEFAULT);
    await app.press("id:return");
    await app.waitFor("text:pressed:carries null:null");
    expect(app.count(DEFAULT)).toBe(1);
  });
}

test("a chat goes back to its own model when the list has it again", async () => {
  const app = await inOrder("read-record", "list-with", "list-without");
  await app.waitFor(DEFAULT);
  await app.press("id:list-with");
  await app.waitFor(OWN);
});

test("a list that comes twice with the chat's model keeps it", async () => {
  const app = await inOrder("read-record", "list-with", "list-with");
  await app.waitFor(OWN);
});

test("a model the person picked stays when the list loses it", async () => {
  const app = await inOrder("read-record", "list-with", "pick-own", "list-without");
  await app.waitFor(OWN);
});
