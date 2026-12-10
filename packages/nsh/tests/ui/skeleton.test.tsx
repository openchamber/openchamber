import { describe, test } from "nsh/test";

import { openUnit } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";
import reactDark from "../../units/skeleton/react.dark.layout.json";
import reactLight from "../../units/skeleton/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };

describe("Skeleton", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`every shape has the React size and fill (${scheme})`, async () => {
      const app = await openUnit("skeleton", { colorScheme: scheme });
      expectReferenceBoxes(app, reference[scheme]);
    });
  }
});
