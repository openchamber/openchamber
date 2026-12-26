import { type App, expect } from "nsh/test";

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

type Drawn = { testID: string | null; bounds: { height: number } };

/** Whether the difference is whole lines: each line height is one text's, and every text is off the same way. */
function isWholeLines(difference: number, lines: readonly number[], most: number): boolean {
  const [line, ...rest] = lines;
  if (line === undefined) return Math.abs(difference) < 1;
  return Array.from({ length: most + 1 }, (_, count) => count).some((count) => isWholeLines(difference - count * line, rest, most));
}

/**
 * How much taller than React's a view is, after checking that only wrapped texts explain it: `lines` has the line
 * height of each text the view wraps itself, `inside` the differences already checked of the views in it, `most` how
 * many lines one text may be off.
 */
export function expectReactHeightAroundLines(
  app: App,
  nodes: readonly Drawn[],
  id: string,
  { lines = [], inside = [], most = 3 }: { lines?: readonly number[]; inside?: readonly number[]; most?: number } = {},
) {
  const height = app.layout(`id:${id}`)?.height;
  const react = nodes.find(({ testID }) => testID === id)?.bounds.height;
  const difference = (height ?? Number.NaN) - (react ?? Number.NaN);
  const own = Math.abs(difference - inside.reduce((sum, part) => sum + part, 0));
  expect({ id, height, react, inside, lines, explained: isWholeLines(own, lines, most) }).toEqual({ id, height, react, inside, lines, explained: true });
  return difference;
}
