import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { branchSelectorPreview } from "../../src/ui/git-branch-selector.states";
import reactDark from "../../units/git-branch-selector/react.dark.layout.json";
import reactLight from "../../units/git-branch-selector/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills, expectHoverFill } from "../helpers/reference-a";

const UNIT = "git-branch-selector";
const BASE = `${UNIT}-base`;
const CREATE = `${BASE}-create`;
const NEW_NAME = `${BASE}-new-name`;
const CONFIRM = `${BASE}-confirm`;
const CANCEL = `${BASE}-cancel`;
const MENU = `${BASE}-root`;
const SEARCH = `id:${MENU} >> label:Search branches... >> nth=0`;
const node = (id: string) => `id:${id}`;

async function preview(state: string) {
  const app = await openUnit(UNIT, {}, { state });
  await app.waitFor(node(`${UNIT}-${state}`));
  return app;
}

async function openPicker() {
  const app = await preview("base");
  await app.press(node(BASE));
  await app.waitFor(node(CREATE));
  return app;
}

function expectControl(app: App, selector: string, role: string, name: string) {
  const control = app.accessibility(selector);
  expect(control?.role).toBe(role);
  expect(control?.name).toBe(name);
}

describe("BranchSelector", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the state frames and triggers have React's height and fill in ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      await app.waitFor("id:fixture");
      const ids = branchSelectorPreview().flatMap(({ id }) => [id, `${id}-frame`]);
      expectHeightsAndFills(app, react, ids);
      for (const id of ids) expect(app.count(node(id))).toBe(1);
    });
  }

  test("shows the translated trigger, rows, badges, notice and group headings from React", async () => {
    const app = await openUnit(UNIT);
    await app.waitFor(node(`${UNIT}-open-recent-feature/review-ahead`));
    const texts = app.texts();
    const entries: Array<{ testID: string; text: string | null }> = reactLight.nodes;
    for (const entry of entries) {
      if (entry.text && !entry.testID.endsWith("-menu-content") && !entry.testID.endsWith("-notice")) {
        expect(texts).toContain(entry.text);
      }
    }
    expect(texts).toContain("HEAD desvinculado");
    const notice = reactLight.nodes.find((entry: { testID: string }) => entry.testID === `${UNIT}-open-notice`);
    expect(texts).toContain(notice?.text);
  });

  test("the disabled trigger stays closed for a press and a keyboard activation", async () => {
    const app = await preview("disabled");
    const trigger = node(`${UNIT}-disabled`);
    expectControl(app, trigger, "button", "main");
    expect(app.accessibility(trigger)?.disabled).toBe(true);
    await expect(app.press(trigger)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    expect(app.count(node(`${UNIT}-disabled-create`))).toBe(0);
    expect(probeCount(app, `${UNIT}-disabled:checkout`)).toBe(0);
  });

  test("hover shows the current-branch tooltip and pressing replaces it with the picker", async () => {
    const app = await preview("base");
    const tooltip = node(`${BASE}-tooltip`);
    expect(app.shows(tooltip)).toBe(false);
    await expectHoverFill(app, reactLight, BASE);
    await app.waitFor(tooltip);
    expect(app.texts()).toContain("Current branch");
    await app.press(node(BASE));
    await app.waitFor(node(CREATE));
    await app.waitUntil(() => !app.shows(tooltip));
  });

  test("the current branch closes without checkout, and a different branch checks out once", async () => {
    const app = await openPicker();
    expectControl(app, node(BASE), "button", "main");
    const options = JSON.stringify(app.accessibility(node(MENU)));
    expect(options).toContain('"role":"listbox"');
    expect(options).toContain('"role":"option"');
    for (const name of ["Create new branch...", "main", "feature/review", "release", "origin/main", "origin/release"]) {
      expect(options).toContain(`"name":"${name}"`);
    }
    expect(app.accessibility(SEARCH)?.name).toBe("Search branches...");
    await app.press(node(`${BASE}-recent-main`));
    await app.waitUntil(() => !app.shows(node(CREATE)));
    expect(probeCount(app, `${BASE}:checkout`)).toBe(0);
    await app.press(node(BASE));
    await app.waitFor(node(`${BASE}-remote-origin/main`));
    await app.press(node(`${BASE}-remote-origin/main`));
    await app.waitUntil(() => !app.shows(node(CREATE)));
    expect(probeCount(app, `${BASE}:checkout`)).toBe(1);
    expect(probeCount(app, `${BASE}:checkout:origin/main`)).toBe(1);
  });

  test("branch search keeps the recent section and skips disabled empty results", async () => {
    const app = await openPicker();
    await app.type(SEARCH, "featurereview");
    expect(app.shows(node(`${BASE}-local-feature/review`))).toBe(true);
    expect(app.shows(node(`${BASE}-recent-main`))).toBe(true);
    expect(app.shows(node(`${BASE}-local-release`))).toBe(false);
    expect(app.shows(node(`${BASE}-remote-empty`))).toBe(true);
    await expect(app.press(node(`${BASE}-remote-empty`))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${BASE}:checkout`)).toBe(0);
    await app.keyboard.press("end");
    await app.keyboard.press("return");
    await app.waitUntil(() => probeCount(app, `${BASE}:checkout:feature/review`) === 1);
    expect(probeCount(app, `${BASE}:checkout`)).toBe(1);
  });

  test("arrows and Ctrl+N/P navigate while the search field has focus", async () => {
    const app = await openPicker();
    await app.type(SEARCH, "release");
    await app.keyboard.press("home");
    await app.keyboard.press("down");
    await app.keyboard.press("ctrl+n");
    await app.keyboard.press("ctrl+n");
    await app.keyboard.press("ctrl+p");
    await app.keyboard.press("return");
    await app.waitUntil(() => probeCount(app, `${BASE}:checkout:release`) === 1);
    expect(probeCount(app, `${BASE}:checkout`)).toBe(1);
  });

  test("Escape closes the search and reopening shows the unfiltered branches", async () => {
    const app = await openPicker();
    await app.type(SEARCH, "zzz");
    expect(app.shows(node(`${BASE}-local-empty`))).toBe(true);
    await app.keyboard.press("escape");
    await app.waitUntil(() => !app.shows(node(CREATE)));
    await app.press(node(BASE));
    await app.waitFor(node(`${BASE}-local-feature/review`));
    expect(app.value(SEARCH)).toBe("");
  });

  test("pressing Create sends a sanitized name once and closes the picker", async () => {
    const app = await openPicker();
    await app.press(node(CREATE));
    await app.waitFor(node(NEW_NAME));
    expect(app.accessibility(node(NEW_NAME))?.name).toBe("New branch name");
    expect(app.value(node(NEW_NAME))).toBe("");
    expectControl(app, node(CONFIRM), "button", "Create");
    expectControl(app, node(CANCEL), "button", "Cancel");
    await expect(app.press(node(CONFIRM))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${BASE}:create`)).toBe(0);
    await app.type(node(NEW_NAME), "feature/new branch");
    await app.press(node(CONFIRM));
    await app.waitUntil(() => !app.shows(node(NEW_NAME)));
    expect(probeCount(app, `${BASE}:create`)).toBe(1);
    expect(probeCount(app, `${BASE}:create:feature/new-branch`)).toBe(1);
  });

  test("Cancel and Escape clear the draft; Return submits the next draft", async () => {
    const app = await openPicker();
    await app.press(node(CREATE));
    await app.type(node(NEW_NAME), "discard");
    await app.press(node(CANCEL));
    await app.waitFor(node(CREATE));
    await app.press(node(CREATE));
    expect(app.value(node(NEW_NAME))).toBe("");
    await app.type(node(NEW_NAME), "also discard");
    await app.keyboard.press("escape");
    await app.waitFor(node(CREATE));
    await app.press(node(CREATE));
    expect(app.value(node(NEW_NAME))).toBe("");
    expect(probeCount(app, `${BASE}:create`)).toBe(0);
    await app.type(node(NEW_NAME), "keep");
    await app.keyboard.press("return");
    await app.waitUntil(() => probeCount(app, `${BASE}:create:keep`) === 1);
    expect(probeCount(app, `${BASE}:create`)).toBe(1);
  });

  test("Tab reaches Create without dismissing or clearing the branch draft", async () => {
    const app = await openPicker();
    await app.press(node(CREATE));
    await app.type(node(NEW_NAME), "from-tab");
    await app.keyboard.press("tab");
    expect(app.value(node(NEW_NAME))).toBe("from-tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    await app.waitFor(node(CREATE));
    expect(probeCount(app, `${BASE}:create`)).toBe(0);
    await app.press(node(CREATE));
    await app.type(node(NEW_NAME), "from-tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    await app.waitUntil(() => probeCount(app, `${BASE}:create:from-tab`) === 1);
    expect(probeCount(app, `${BASE}:create`)).toBe(1);
  });

  test("pending creation disables both actions and rejected creation keeps a retryable draft", async () => {
    const busy = await preview("creating");
    const creating = `${UNIT}-creating`;
    await busy.waitFor(node(`${creating}-confirm`));
    for (const control of ["confirm", "cancel"]) {
      await expect(busy.press(node(`${creating}-${control}`))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    }
    expect(busy.accessibility(node(`${creating}-confirm`))?.busy).toBe(true);
    expect(probeCount(busy, `${creating}:create`)).toBe(0);

    const error = await preview("create-error");
    const failed = `${UNIT}-create-error`;
    await error.waitFor(node(`${failed}-confirm`));
    await error.press(node(`${failed}-confirm`));
    await error.waitUntil(() => error.enabled(node(`${failed}-confirm`)));
    expect(error.value(node(`${failed}-new-name`))).toBe("feature/new");
    expect(probeCount(error, `${failed}:create`)).toBe(1);
  });

  test("the mobile sheet is searchable, closes, and checks out once from a row press", async () => {
    const app = await preview("mobile");
    const mobile = `${UNIT}-mobile`;
    expectControl(app, node(mobile), "button", "main");
    expectControl(app, node("panel-close"), "button", "Close");
    expectControl(app, node(`${mobile}-local-feature/review`), "button", "feature/review 1 commit not pushed");
    expect(app.accessibility(node(`${mobile}-panel`))?.name).toBe("Current branch");
    expect(app.accessibility(`id:${mobile}-search >> label:Search branches... >> nth=0`)?.name).toBe("Search branches...");
    await app.press(node("panel-close"));
    await app.waitUntil(() => !app.shows(node("panel-close")));
    expect(probeCount(app, `${mobile}:checkout`)).toBe(0);
    await app.press(node(mobile));
    await app.waitFor(node(`${mobile}-search`));
    await app.type(node(`${mobile}-search`), "release");
    expect(app.shows(node(`${mobile}-local-feature/review`))).toBe(false);
    await app.press(node(`${mobile}-local-release`));
    await app.waitUntil(() => !app.shows(node("panel-close")));
    expect(probeCount(app, `${mobile}:checkout`)).toBe(1);
    expect(probeCount(app, `${mobile}:checkout:release`)).toBe(1);
  });
});
