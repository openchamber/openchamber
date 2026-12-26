import { colorScheme } from "nsh";

import { fontList, MONOSPACE } from "../font";
import type { PageSeam } from "../seam";
import { tokenColors, tokenLooks } from "./code";

const sheets = new WeakSet<PageSeam>();

function tokenSheet(seam: PageSeam): void {
  const { defaultView: window } = seam.root.ownerDocument;
  const sheet = new window.CSSStyleSheet();
  const { ownerDocument } = seam.root;
  ownerDocument.adoptedStyleSheets = [...ownerDocument.adoptedStyleSheets, sheet];
  const names = tokenColors();
  const { css } = tokenLooks();
  seam.reactive.renderEffect(() => {
    colorScheme();
    const mono = seam.token("font-mono");
    const values = names.flatMap((name) => {
      const color = seam.token(name);
      return color == null ? [] : [`--md-${name}:${color};`];
    });
    sheet.replaceSync(`${css}.md,.pg-code{${values.join("")}--md-mono:${fontList(mono, MONOSPACE)};}`);
  });
}

export function useTokenSheet(seam: PageSeam): void {
  if (sheets.has(seam)) return;
  sheets.add(seam);
  seam.reactive.runWithOwner(null, () => tokenSheet(seam));
}
