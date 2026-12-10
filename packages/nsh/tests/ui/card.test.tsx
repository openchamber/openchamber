import { describe, expect, test } from "nsh/test";

import { expectHeightsAndFills } from "../helpers/reference-a";
import { openUnit } from "../helpers/open-unit";
import reactDark from "../../units/card/react.dark.layout.json";
import reactLight from "../../units/card/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };

describe("Card", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`every part has the React height and fill (${scheme})`, async () => {
      const app = await openUnit("card", { colorScheme: scheme });
      expectHeightsAndFills(app, reference[scheme]);
    });
  }

  test("the header keeps the empty second row of its grid under the title", async () => {
    const app = await openUnit("card");
    const header = app.layout("id:card-header");
    const title = app.layout("id:card-title");
    expect((header?.height ?? 0) - (title?.height ?? 0)).toBe(6);
  });

  test("the content is inset 24 points from the card's sides", async () => {
    const app = await openUnit("card");
    const card = app.layout("id:card");
    const body = app.layout("id:card-body");
    expect((body?.x ?? 0) - (card?.x ?? 0)).toBe(25);
  });
});
