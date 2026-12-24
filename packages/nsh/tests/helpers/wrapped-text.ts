import { expect } from "nsh/test";

/**
 * A box's height without its wrapped texts. The test host has no fonts and gives every letter one width, so a long text
 * takes another number of lines here than in React. Each text still has to be whole lines of React's line height.
 */
export function heightAroundTexts(height: number | undefined, texts: readonly { height: number | undefined; line: number }[]) {
  for (const { height: text = 0, line } of texts) {
    expect({ text, lines: text > 0 && Number.isInteger(text / line) }).toEqual({ text, lines: true });
  }
  return texts.reduce((rest, { height: text = 0 }) => rest - text, height ?? Number.NaN);
}
