import { expect, test } from "nsh/test";
import theme from "../../theme/themes/openchamber.theme.json";

// React's `--font-mono` with the `ui-monospace` Chromium skips left out, so
// the engine resolves it as React's Chromium does: Menlo on macOS, Cascadia
// Mono or Consolas on Windows, fontconfig's monospace on Linux.
const MONO = '"SFMono-Regular", "Menlo", "Cascadia Mono", "Segoe UI Mono", monospace';
const SANS = '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif';

for (const variant of ["light", "dark"] as const) {
  test(`the default theme's ${variant} font stacks resolve as Chromium's`, () => {
    expect(theme.cssVars[variant]["font-mono"]).toBe(MONO);
    expect(theme.cssVars[variant]["font-sans"]).toBe(SANS);
  });
}
