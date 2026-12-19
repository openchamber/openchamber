import { expect } from "nsh/test";

/** React's textContent joins descendant nodes. NSH returns the individual text runs in order.
 * Require complete consecutive runs: "Save" must not match a single "Save as…" label. */
export function expectReactText(runs: readonly string[], text: string) {
  for (let start = 0; start < runs.length; start++) {
    let length = 0;
    for (let at = start; at < runs.length && text.startsWith(runs[at], length); at++) {
      length += runs[at].length;
      if (length === text.length) return;
    }
  }
  expect(runs).toContain(text);
}
