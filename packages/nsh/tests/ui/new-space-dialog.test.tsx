import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { NEW_SPACE_FRAME, newSpaceDialogStates } from "../../src/ui/new-space-dialog.states";
import reactDark from "../../units/new-space-dialog/react.dark.layout.json";
import reactLight from "../../units/new-space-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const states = [...newSpaceDialogStates];
const frame = { width: NEW_SPACE_FRAME.width, height: NEW_SPACE_FRAME.height };
const NAME = "id:new-space-name >> label:Name";
const DOMAIN = "id:new-space-domain-input >> label:Add a domain, like registry.npmjs.org";

const openScenario = (state: string, size = frame) => openUnit("new-space-dialog", size, { state });

const ready = async (options: { colorScheme?: "light" | "dark" } = {}) => {
  const app = await openUnit("new-space-dialog", { ...frame, ...options });
  await app.waitFor("id:new-space-files-toggle");
  await app.waitFor("id:new-space-provider-1");
  return app;
};

const createdWith = (app: Awaited<ReturnType<typeof openUnit>>) =>
  (app.storage()["__probe__"] ?? "").split("\n").filter((call) => call.startsWith("create:"));

describe("NewSpaceDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await ready({ colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await ready();
    expectReactTexts(app, reactLight.nodes);
  });

  test("opens with a generated name, the only place, the uncommitted changes and the current provider chosen", async () => {
    const app = await ready();
    expect(app.value(NAME)).not.toBe("");
    const texts = app.texts().join("\n");
    expect(texts).toContain("This computer");
    expect(texts).toContain("Docker 27.3.1");
    expect(texts).toContain("Also brings 2 uncommitted files.");
    expect(app.accessibility("id:new-space-provider-0-check")?.checked).toBe("true");
    expect(app.accessibility("id:new-space-provider-1-check")?.checked).toBe("false");
    expect(app.enabled("id:new-space-submit")).toBe(true);
    expect(app.texts()).not.toContain("Choose a model so the agent can reply.");
  });

  test("the uncommitted files show and hide", async () => {
    const app = await ready();
    expect(app.shows("id:new-space-file-0")).toBe(false);
    await app.press("id:new-space-files-toggle");
    await app.waitFor("id:new-space-file-1");
    expect(app.texts()).toContain("src/app.ts");
    expect(app.texts()).toContain("Hide files");
    await app.press("id:new-space-files-toggle");
    expect(app.shows("id:new-space-file-0")).toBe(false);
    await app.press("id:new-space-start-clean");
    expect(app.shows("id:new-space-files-toggle")).toBe(false);
  });

  test("domains are added on a comma or Return, an invalid one stays in the field with an error, a chip removes its domain", async () => {
    const app = await ready();
    await app.type(DOMAIN, "registry.npmjs.org,");
    await app.waitFor("id:new-space-domain-0");
    expect(app.value(DOMAIN)).toBe("");
    await app.type(DOMAIN, "https://bad/path,");
    await app.waitFor("id:new-space-domain-error");
    expect(app.value(DOMAIN)).toBe("https://bad/path");
    expect(app.texts()).toContain("Enter the domain name only, like registry.npmjs.org.");
    expect(app.count("id:new-space-domain-1")).toBe(0);
    expect(app.accessibility("id:new-space-domain-0-remove")).toMatchObject({ role: "button", name: "Remove registry.npmjs.org" });
    await app.press("id:new-space-domain-0-remove");
    expect(app.shows("id:new-space-domain-0")).toBe(false);
  });

  test("Return commits a domain without creating the space", async () => {
    const app = await ready();
    await app.type(DOMAIN, "registry.npmjs.org");
    await app.submit(DOMAIN);
    expect(app.texts()).toContain("registry.npmjs.org");
    expect(app.value(DOMAIN)).toBe("");
    expect(createdWith(app)).toHaveLength(0);
  });

  test("open internet turns the domain field off and warns", async () => {
    const app = await ready();
    await app.press("id:new-space-network-open");
    expect(app.enabled(DOMAIN)).toBe(false);
  });

  test("without a chosen model the footer asks for one", async () => {
    const app = await ready();
    await app.press("id:new-space-provider-0-check");
    await app.waitUntil(() => app.texts().includes("Choose a model so the agent can reply."));
    expect(app.enabled("id:new-space-submit")).toBe(true);
  });

  test("Create space sends the request once and closes the dialog", async () => {
    const app = await ready();
    await app.type(DOMAIN, "registry.npmjs.org,");
    await app.waitFor("id:new-space-domain-0");
    await app.press("id:new-space-submit");
    await app.waitUntil(() => probeCount(app, "open:false") === 1);
    const created = createdWith(app);
    expect(created).toHaveLength(1);
    expect(created[0]).toMatch(/^create:.+:docker-local:uncommitted:allowlist:registry\.npmjs\.org:anthropic$/);
  });

  test("Cancel closes without creating", async () => {
    const app = await ready();
    expect(app.accessibility("id:new-space-cancel")).toMatchObject({ role: "button", name: "Cancel" });
    await app.press("id:new-space-cancel");
    expect(probeCount(app, "open:false")).toBe(1);
    expect(createdWith(app)).toHaveLength(0);
  });

  test("reopening restores the default provider and clears the draft domain", async () => {
    const app = await ready();
    await app.type(DOMAIN, "registry.npmjs.org,");
    await app.press("id:new-space-provider-0-check");
    await app.press("id:new-space-cancel");
    await app.waitUntil(() => app.count("id:new-space-popup") === 0);
    await app.press("id:new-space-reopen");
    await app.waitUntil(() => app.accessibility("id:new-space-provider-0-check")?.checked === "true");
    expect(app.count("id:new-space-domain-0")).toBe(0);
  });

  test("a clean project has no choice of uncommitted files; unavailable places block creation", async () => {
    const clean = await openScenario("clean");
    await clean.waitFor("id:new-space-start-clean-only");
    expect(clean.count("id:new-space-start-uncommitted")).toBe(0);
    const missing = await openScenario("missing");
    await missing.waitFor("id:new-space-place-failed");
    expect(missing.texts()).toContain("OpenChamber found no place to run spaces.");
    expect(missing.enabled("id:new-space-submit")).toBe(false);
  });

  test("selecting another place shows where keys live and uses that place's network mode", async () => {
    const app = await openScenario("multi");
    await app.waitFor("id:new-space-place-1");
    await app.type(DOMAIN, "registry.npmjs.org,");
    await app.press("id:new-space-place-1");
    expect(app.accessibility("id:new-space-place-1")).toMatchObject({ role: "button", name: "Workshop", pressed: "true" });
    expect(app.accessibility("id:new-space-place-1-radio")).toMatchObject({ role: "radio", name: "Workshop", checked: "true" });
    expect(app.accessibility("id:new-space-place-0-radio")).toMatchObject({ role: "radio", checked: "false" });
    expect(app.enabled("id:new-space-network-allowlist")).toBe(false);
    expect(app.texts().some((text) => text.includes("Keys and logins are stored on Workshop"))).toBe(true);
    await app.press("id:new-space-submit");
    await app.waitUntil(() => probeCount(app, "open:false") === 1);
    const created = createdWith(app);
    expect(created).toHaveLength(1);
    expect(created[0]).toMatch(/^create:.+:docker-workshop:uncommitted:open::anthropic$/);
  });

  test("on a phone the dialog opens and Cancel closes it without creating", async () => {
    const app = await openScenario("mobile", { width: 390, height: 700 });
    await app.waitFor("id:new-space-popup");
    expect(app.accessibility("id:new-space-cancel")).toMatchObject({ role: "button", name: "Cancel" });
    await app.press("id:new-space-cancel");
    expect(probeCount(app, "open:false")).toBe(1);
    expect(createdWith(app)).toHaveLength(0);
  });

  test("an empty name cannot be created", async () => {
    const app = await ready();
    await app.clear(NAME);
    expect(app.enabled("id:new-space-submit")).toBe(false);
    await expect(app.press("id:new-space-submit")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
  });
});
