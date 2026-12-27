import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { FIRST_PATH, SECOND_PATH, walkthroughStreamStates } from "../../src/ui/walkthrough-stream.states";
import reactDark from "../../units/walkthrough-stream/react.dark.layout.json";
import reactLight from "../../units/walkthrough-stream/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const BASE = "walkthrough-stream-base";
const STOP = `${BASE}-walkthrough-stop-first`;
const FILE_A = `${STOP}-file-0`;
const FILE_B = `${STOP}-file-1`;

for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`matches React frame and section height and fill in ${colorScheme}`, async () => {
    const app = await openUnit("walkthrough-stream", { colorScheme, height: 4300 });
    for (const { id, sample } of walkthroughStreamStates) {
      for (const testID of [`${id}-frame`, id, ...(sample === "empty" ? [] : [`${id}-walkthrough-stop-first`])]) {
        const node = reference.nodes.find((entry: { testID: string }) => entry.testID === testID);
        expect({ testID, found: node !== undefined }).toEqual({ testID, found: true });
        expectReactBox({ testID, height: app.layout(`id:${testID}`)?.height }, { testID, height: node?.bounds.height });
        expectReactBox({ testID, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, { testID, fill: node?.background ?? null });
      }
    }
    // The second of these files tells two changes that hide no lines between them.
    for (const testID of ["walkthrough-stream-tail-uncovered", "walkthrough-stream-tail-uncovered-file-1"]) {
      const node = reference.nodes.find((entry: { testID: string }) => entry.testID === testID);
      expectReactBox({ testID, height: app.layout(`id:${testID}`)?.height }, { testID, height: node?.bounds.height });
    }
    expectReactTexts(app, reference.nodes);
  });
}

test("folds steps and files, resets explicit expansion on review, reveals a find match, and filters reviewed files", async () => {
  const app = await openUnit("walkthrough-stream", {}, { only: BASE });
  const expanded = (id: string) => app.accessibility(`id:${id}-toggle`)?.expanded;
  expect(app.texts()).toContain("Step one prose.");
  expect(expanded(FILE_A)).toBe(true);
  expect(expanded(FILE_B)).toBe(true);
  await app.press(`id:${FILE_A}-toggle`);
  expect(expanded(FILE_A)).toBe(false);
  expect(expanded(FILE_B)).toBe(true);
  await app.press(`id:${FILE_A}-toggle`);
  expect(expanded(FILE_A)).toBe(true);
  await app.press(`id:${FILE_A}-review`);
  expect(probeCount(app, `${BASE}:review:${FIRST_PATH}`)).toBe(1);
  expect(expanded(FILE_A)).toBe(false);
  expect(app.accessibility(`id:${FILE_A}-review`)?.pressed).toBe("true");
  expect(app.accessibility(`id:${STOP}-toggle`)).toMatchObject({ role: "button", name: t("walkthrough.stop.collapseAria", { title: "First step" }), expanded: true });
  await app.press(`id:${STOP}-toggle`);
  expect(app.texts()).not.toContain("Step one prose.");
  expect(app.count(`id:${FILE_A}-toggle`)).toBe(0);
  expect(app.count(`id:${FILE_B}-toggle`)).toBe(0);
  expect(app.accessibility(`id:${STOP}-toggle`)?.name).toBe(t("walkthrough.stop.expandAria", { title: "First step" }));
  await app.press(`id:${BASE}-find`);
  expect(app.texts()).toContain("Step one prose.");
  expect(expanded(FILE_A)).toBe(true);
  await app.press(`id:${FILE_A}-review`);
  await app.press(`id:${BASE}-find`);
  expect(expanded(FILE_A)).toBe(true);
  await app.press(`id:${FILE_A}-review`);
  expect(expanded(FILE_A)).toBe(false);
  await app.press(`id:${BASE}-filter`);
  expect(app.texts()).toContain("Step one prose.");
  expect(app.count(`id:${FILE_A}-toggle`)).toBe(0);
  expect(app.accessibility(`id:${FILE_B}-toggle`)?.name).toBe(SECOND_PATH);
  await app.press(`id:${FILE_B}-review`);
  expect(probeCount(app, `${BASE}:review:${SECOND_PATH}`)).toBe(1);
  expect(app.texts()).toContain(t("diffView.reviewed.allReviewed"));
  expect(app.count(`id:${FILE_B}-toggle`)).toBe(0);
  await app.press(`id:${BASE}-filter`);
  expect(expanded(FILE_A)).toBe(false);
  expect(expanded(FILE_B)).toBe(false);
});

test("uncovered changes expand separately and show a routine note for their file run", async () => {
  const id = "walkthrough-stream-stale";
  const app = await openUnit("walkthrough-stream", {}, { only: id });
  const toggle = `id:${id}-uncovered-toggle`;
  expect(app.accessibility(toggle)).toMatchObject({ role: "button", expanded: false, name: t("walkthrough.uncovered.title", { count: 3 }) });
  await app.press(toggle);
  expect(app.accessibility(toggle)?.expanded).toBe(true);
  expect(app.texts()).toContain("Regenerates the report.");
  await app.press(toggle);
  expect(app.accessibility(toggle)?.expanded).toBe(false);
  expect(app.texts()).not.toContain("Regenerates the report.");
});
