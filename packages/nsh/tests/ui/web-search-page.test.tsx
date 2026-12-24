import { expect, test } from "nsh/test";

import { FIXTURE_SEARCH_URL, FIXTURE_WEB_SEARCH_KEY, WEB_SEARCH_ID } from "../../src/ui/web-search-page.states";
import reactDark from "../../units/web-search-page/react.dark.layout.json";
import reactLight from "../../units/web-search-page/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";

const ID = WEB_SEARCH_ID;
const part = (name: string) => `id:${ID}-${name}`;
const openState = (state: string) => openUnit(ID, {}, { state });

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`provider cards match the React layout in ${scheme}`, async () => {
    const app = await openUnit(ID, { colorScheme: scheme });
    const ids = [ID, `${ID}-provider-basic`, `${ID}-provider-key`, `${ID}-provider-form`];
    for (const id of ids) expect(reference.nodes.some((node: { testID: string | null }) => node.testID === id)).toBe(true);
    await app.waitFor(part("provider-basic"));
    const wrapped = `${ID}-provider-basic`;
    const tile = `${wrapped}-card`;
    expect(app.count(`id:${tile}`)).toBe(1);
    const nodes = reference.nodes.map((node: ReferenceNode) => (node.testID === wrapped ? { ...node, testID: tile } : node));
    expectHeightsAndFills(app, { nodes }, ids.map((id) => (id === wrapped ? tile : id)));
  });
}

test("pending, empty, failed and old runtime settings remain distinct", async () => {
  const pending = await openState("pending");
  expect(pending.texts().join(" ")).toMatch(/Loading web search settings/);
  expect(pending.count(part("retry"))).toBe(0);
  const empty = await openState("empty");
  expect(empty.texts()).toContain("OpenCode offers no web search providers.");
  expect(empty.count(part("mode-chip-random"))).toBe(0);
  const failed = await openState("failed");
  expect(failed.texts()).toContain("Couldn't read web search settings from OpenCode.");
  expect(failed.accessibility(part("retry"))?.label).toBe("Retry");
  await failed.press(part("retry"));
  await failed.waitFor(part("provider-basic"));
  expect(probeCount(failed, "failed:read")).toBe(2);
  const outdated = await openState("needs-update");
  expect(outdated.count(part("retry"))).toBe(1);
  expect(outdated.texts()).not.toContain("Couldn't read web search settings from OpenCode.");
});

test("the project override disables mode and provider selection", async () => {
  const app = await openState("project-override");
  expect(app.enabled(part("mode-chip-off"))).toBe(false);
  expect(app.texts().join(" ")).toContain("/work/projects/dashboard/opencode.json");
  await app.press(part("provider-basic"));
  expect(app.enabled(part("use"))).toBe(false);
  expect(probeCount(app, "project-override:selection:basic")).toBe(0);
});

test("selection changes the mode and using a provider updates its in-use badge", async () => {
  const app = await openState("providers");
  await app.press(part("mode-chip-random"));
  expect(probeCount(app, "providers:selection:random")).toBe(1);
  expect(app.texts().join(" ")).toContain("rate limit");
  await app.press(part("provider-basic-card"));
  await app.press(part("use"));
  expect(probeCount(app, "providers:selection:basic")).toBe(1);
  await app.press(part("back"));
  expect(app.texts()).toContain("In use");
});

test("Enter saves a complete masked API key and removal clears its saved status", async () => {
  const app = await openState("providers");
  await app.press(part("provider-key"));
  expect(app.enabled(part("save"))).toBe(false);
  await app.type(part("key"), ` ${FIXTURE_WEB_SEARCH_KEY} `);
  expect(app.enabled(part("save"))).toBe(true);
  await app.keyboard.press("enter");
  expect(probeCount(app, "providers:credential:key:matches")).toBe(1);
  expect(app.texts()).toContain("Key saved");
  await app.press(part("remove"));
  expect(probeCount(app, "providers:remove:key")).toBe(1);
  expect(app.value(part("key"))).toBe("");
  expect(app.enabled(part("save"))).toBe(false);
});

test("a form saves its required URL and optional region without sending a key", async () => {
  const app = await openState("providers");
  await app.press(part("provider-form"));
  expect(app.count(part("key"))).toBe(0);
  expect(app.enabled(part("save"))).toBe(false);
  await app.type(part("field-url"), ` ${FIXTURE_SEARCH_URL} `);
  await app.type(part("field-region"), " europe ");
  await app.press(part("save"));
  expect(probeCount(app, "providers:credential:form:matches")).toBe(1);
  expect(app.texts()).toContain("Connected");
});

test("environment keys have no edit or removal controls and unknown keys stay unknown", async () => {
  const app = await openState("providers");
  await app.press(part("provider-env-card"));
  expect(app.texts().join(" ")).toContain("SEARCH_TEST_KEY");
  expect(app.count(part("save"))).toBe(0);
  expect(app.count(part("remove"))).toBe(0);
  const unknown = await openState("unknown-keys");
  await unknown.press(part("provider-basic-card"));
  expect(unknown.texts()).toContain("Couldn't read which keys are set.");
  expect(unknown.count(part("key"))).toBe(0);
});

for (const state of ["enterprise", "machine"]) {
  test(`${state} hides credential entry and still allows removing a stored credential`, async () => {
    const app = await openState(state);
    await app.press(part("provider-key"));
    expect(app.count(part("key"))).toBe(0);
    expect(app.count(part("save"))).toBe(0);
    if (state === "machine") expect(app.texts().join(" ")).toContain("Build machine:");
    await app.press(part("back"));
    await app.press(part("provider-saved-card"));
    expect(app.enabled(part("remove"))).toBe(true);
    await app.press(part("remove"));
    expect(probeCount(app, `${state}:remove:saved`)).toBe(1);
    expect(app.count(part("key"))).toBe(0);
  });
}

test("reading the provider list again keeps a half-typed key and half-filled form", async () => {
  const app = await openState("providers");
  await app.press(part("provider-key"));
  await app.type(part("key"), FIXTURE_WEB_SEARCH_KEY.slice(0, 7));
  await app.press(part("refresh"));
  expect(app.value(part("key"))).toBe(FIXTURE_WEB_SEARCH_KEY.slice(0, 7));
  await app.press(part("back"));
  await app.press(part("provider-form"));
  await app.type(part("field-url"), FIXTURE_SEARCH_URL);
  await app.type(part("field-region"), "europe");
  await app.press(part("refresh"));
  expect(app.value(part("field-region"))).toBe("europe");
  await app.press(part("save"));
  expect(probeCount(app, "providers:credential:form:matches")).toBe(1);
});
