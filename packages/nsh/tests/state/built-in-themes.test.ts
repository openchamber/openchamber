import { expect, test } from "nsh/test";

import * as here from "@/lib/theme/themes";
import * as react from "../../../ui/src/lib/theme/themes/index";
import { BUILT_IN_THEMES } from "../../src/state/built-in-themes.generated";

test("every built-in theme is the one packages/ui builds, in its order", () => {
  expect(here.themes === react.themes).toBe(false);
  expect(here.themes.map((theme) => JSON.stringify({ ...theme }))).toEqual(react.themes.map((theme) => JSON.stringify({ ...theme })));
  expect(here.themes[0]).toBe(here.getThemeById(here.themes[0].metadata.id));
});

test("the defaults and the renamed ids name the same themes as in packages/ui", () => {
  expect([here.DEFAULT_LIGHT_THEME_ID, here.DEFAULT_DARK_THEME_ID]).toEqual([react.DEFAULT_LIGHT_THEME_ID, react.DEFAULT_DARK_THEME_ID]);
  for (const dark of [true, false]) expect(here.getDefaultTheme(dark).metadata).toEqual(react.getDefaultTheme(dark).metadata);
  for (const id of ["app-light", "app-dark", "dracula-dark", "constructor", "gone"]) expect(here.getThemeById(id)?.metadata.id).toEqual(react.getThemeById(id)?.metadata.id);
});

test("the names of the themes are read without their colors", () => {
  const parse = JSON.parse;
  let parsed = 0;
  JSON.parse = (text: string) => { parsed += 1; return parse(text); };
  try {
    const [metadata] = BUILT_IN_THEMES[20];
    const theme = here.themes[20];
    expect(theme.metadata).toBe(metadata);
    expect(parsed).toBe(0);
    expect(theme.colors).toBe(theme.colors);
    expect(parsed <= 1).toBe(true);
  } finally {
    JSON.parse = parse;
  }
});
