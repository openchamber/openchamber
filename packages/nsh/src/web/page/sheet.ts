import { colorScheme } from "nsh";

import { currentTheme } from "../../ui/root-size";
import { baseCss } from "./base-css";
import { fontList, MONOSPACE } from "./font";
import type { PageSeam } from "./seam";
import { sized } from "./sized";
import utilities from "./utilities.generated.json";

export function addSheets(seam: PageSeam): void {
  const document = seam.root.ownerDocument;
  const window = document.defaultView;
  const rules = new window.CSSStyleSheet();
  const colors = new window.CSSStyleSheet();
  const earlier = new Set(seam.root.$pageSheets);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets.filter((sheet) => !earlier.has(sheet)), rules, colors];
  seam.root.$pageSheets = [rules, colors];
  const text = baseCss() + utilities.css.join("\n");
  seam.reactive.renderEffect(() => { rules.replaceSync(sized(text, currentTheme())); });
  seam.reactive.renderEffect(() => {
    colorScheme();
    const values = utilities.tokens.flatMap((name) => {
      const given = seam.token(name);
      const value = name === "font-mono" ? fontList(given, MONOSPACE) : name === "font-sans" ? fontList(given) : given;
      return value == null ? [] : [`--p-${name}:${value};`];
    });
    colors.replaceSync(`.pg{${values.join("")}}`);
  });
}
