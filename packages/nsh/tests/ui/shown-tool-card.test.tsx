import { expectReactBox, matchesReactHeight } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import reactDark from "../../units/shown-tool-card/react.dark.layout.json";
import reactLight from "../../units/shown-tool-card/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "shown-tool-card";

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the workflow card matches the React layout in ${scheme}`, async () => {
    const app = await openUnit(unit, { colorScheme: scheme });
    const react = reference.nodes.find((node: { testID: string | null }) => node.testID === "workflow");
    const native = app.layout("id:workflow");
    if (!react || !native) throw new Error("Expected the actual workflow card in both fixtures");
    expectReactBox({ id: react?.testID, height: native.height }, { id: react?.testID, height: react.bounds.height });
    expect(native.width).toBe(react.bounds.width);
    expectReactBox({ id: "workflow", fill: app.viewStyle("id:workflow")?.backgroundColor ?? null }, {
      id: "workflow", fill: react.background,
    });
  });
}

test("workflow approval targets the proposed run and session", async () => {
  const app = await openUnit(unit);
  expect(app.texts()).toContain("Garden preview");
  expect(app.accessibility("id:workflow-approve")).toMatchObject({ role: "button", name: "Run workflow", disabled: false });
  await app.press("id:workflow-approve");
  expect(probeCount(app, "approve:ses_shown_card:run_shown_card")).toBe(1);
});

test("generated image download keeps the image, session and message binding", async () => {
  const app = await openUnit(`${unit}-images`);
  const button = "id:images-image-0-download";
  expect(app.accessibility(button)).toMatchObject({ role: "button", disabled: false });
  await app.hover("id:images-image-0");
  await app.press(button);
  expect(probeCount(app, "download:/workspace/garden-preview.png:/workspace:ses_shown_card:msg_shown_card")).toBe(1);
});

test("the three secret actions reach distinct cards", async () => {
  const request = await openUnit(`${unit}-secret`);
  expect(request.texts()).toContain("Photo service key");
  expect(request.accessibility("role:button[Save securely]")?.disabled).toBe(true);
  const run = await openUnit(`${unit}-secret-run`);
  expect(run.texts()).toContain("Secrets for photo-service");
  expect(run.texts()).toContain("Photo service key");
  const forget = await openUnit(`${unit}-secret-forget`);
  expect(forget.texts()).toContain("Forget the saved secrets?");
  expect(forget.texts()).toContain("PHOTO_KEY");
});

test("a page and an unrecognized empty output take the same fallback renderer", async () => {
  const page = await openUnit(`${unit}-page`);
  expect(page.texts()).toContain("A preview of the garden.");
  const empty = await openUnit(`${unit}-empty`);
  expect(matchesReactHeight(empty.layout("id:card-frame")?.height, 0)).toBe(true);
  expect(empty.texts()).toEqual([]);
});
