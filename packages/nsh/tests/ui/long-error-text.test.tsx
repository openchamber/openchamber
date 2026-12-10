import { expect, test } from "nsh/test";

import dark from "../../units/long-error-text/react.dark.layout.json";
import light from "../../units/long-error-text/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

for (const [scheme, reference] of [["light", light], ["dark", dark]] as const) {
  test(`renders the frozen error texts and controls in ${scheme}`, async () => {
    const app = await openUnit("long-error-text", { colorScheme: scheme, height: reference.root.height });
    expect(app.texts()).toEqual(reference.nodes.flatMap((node) => node.text ? [node.text] : []));
    for (const node of reference.nodes) {
      expect(app.count(`id:${node.testID}`)).toBe(1);
      if (node.testID.endsWith("-viewport")) {
        expect(app.layout(`id:${node.testID}`)?.width).toBe(node.bounds.width);
      }
      if (node.testID.endsWith("-toggle")) {
        expect(app.layout(`id:${node.testID}`)?.height).toBe(node.bounds.height);
        expect(app.accessibility(`id:${node.testID}`)).toMatchObject({
          role: "button", name: node.text, expanded: node.text === "Show less",
        });
      }
    }
    for (const id of ["short", "chars-1000"]) {
      expect(app.count(`id:${id}-toggle`)).toBe(0);
      expect(app.count(`id:${id}-viewport`)).toBe(0);
    }
  });
}

test("expansion follows the error string on the same instance", async () => {
  const app = await openUnit("long-error-text", {}, { live: "true" });
  const frozen = (id: string) => light.nodes.find((node) => node.testID === `${id}-text`)!.text;
  expect(app.texts()).toContain(frozen("chars-1001-collapsed"));
  await app.press("id:live-toggle");
  expect(app.texts()).toContain(frozen("chars-1001-expanded"));
  await app.press("id:replace-error");
  expect(app.texts()).toContain(frozen("six-lines"));
  expect(app.accessibility("id:live-toggle")?.expanded).toBe(false);
  await app.press("id:replace-error");
  expect(app.accessibility("id:live-toggle")?.expanded).toBe(true);
  await app.press("id:live-toggle");
  expect(app.texts()).toContain(frozen("chars-1001-collapsed"));
});

test("the full error scrolls inside its capped viewport", async () => {
  const app = await openUnit("long-error-text", { height: light.root.height });
  expect(app.layout("id:scroll-cap-viewport")?.height).toBe(384);
  const top = app.layout("id:scroll-cap-text")!.y;
  const toggle = app.layout("id:scroll-cap-toggle")!.y;
  await app.scroll("id:scroll-cap-viewport", 180);
  expect(app.layout("id:scroll-cap-text")!.y).toBeLessThan(top);
  expect(app.layout("id:scroll-cap-toggle")!.y).toBe(toggle);
});
