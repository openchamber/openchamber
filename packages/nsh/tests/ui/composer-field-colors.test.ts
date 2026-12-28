import { expect, test } from "bun:test";

import { EDITOR_COLORS, FIELD_COLORS } from "../../src/ui/composer/field-colors";
import { classes } from "../../src/web/page/classes";
import utilities from "../../src/web/page/utilities.generated.json";

for (const [name, colors, token] of [["draft", FIELD_COLORS, "oc-text-selection"], ["comment", EDITOR_COLORS, "field-selection"]] as const) {
  test(`a selected ${name} takes the theme's selection color at full strength`, () => {
    const drawn = classes(`pe-3 text-[14px] leading-[21px] ${colors}`).split(" ");
    const fills = drawn.flatMap((word) => utilities.css.filter((rule) => rule.startsWith(`.${word.replaceAll(":", "\\:")}::selection,`)));
    expect(fills.map((rule) => /\{(.*)\}/.exec(rule)?.[1])).toEqual([`background-color:var(--p-${token})`]);
  });
}
