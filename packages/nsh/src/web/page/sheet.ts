import { colorScheme } from "nsh";

import { BASE_CSS } from "./base-css";
import type { PageSeam } from "./seam";
import utilities from "./utilities.generated.json";

export function addSheets(seam: PageSeam): void {
  const document = seam.root.ownerDocument;
  const window = document.defaultView;
  const rules = new window.CSSStyleSheet();
  rules.replaceSync(BASE_CSS + utilities.css.join("\n"));
  const colors = new window.CSSStyleSheet();
  const earlier = new Set(seam.root.$pageSheets);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets.filter((sheet) => !earlier.has(sheet)), rules, colors];
  seam.root.$pageSheets = [rules, colors];
  seam.reactive.renderEffect(() => {
    colorScheme();
    const values = utilities.tokens.flatMap((name) => {
      const value = seam.token(name);
      return value == null ? [] : [`--p-${name}:${value};`];
    });
    colors.replaceSync(`.pg{${values.join("")}}`);
  });
}
