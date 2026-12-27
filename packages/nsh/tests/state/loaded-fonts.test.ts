import { expect, test } from "nsh/test";

import { fontLoaded, loadedFonts, registeredFamilies, withRegisteredFamilies } from "../../src/state/loaded-fonts";

const manrope = { family: "Manrope", url: "https://fonts.test/manrope.woff2" };
const mono = { family: "Commit Mono", url: "https://fonts.test/commit-mono.woff2" };

test("a picture asks for a font by the name the page draws it with", () => {
  expect(withRegisteredFamilies([manrope, mono])).toEqual([manrope, mono]);
  const before = loadedFonts();
  fontLoaded(manrope, "Manrope Variable");
  expect(loadedFonts()).toBe(before + 1);
  expect(registeredFamilies().get("Manrope")).toBe("Manrope Variable");
  expect(withRegisteredFamilies([manrope, mono])).toEqual([{ ...manrope, family: "Manrope Variable" }, mono]);
});
