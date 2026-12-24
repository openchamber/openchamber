import { expect, open, test } from "nsh/test";

import theme from "../../theme/themes/openchamber.theme.json";

for (const scheme of ["light", "dark"] as const) {
  test(`an issue, pull request or workflow icon takes its state's theme colour and follows the state, ${scheme}`, async () => {
    const app = await open("./state-icon-app.tsx", { colorScheme: scheme });
    const tokens = theme.cssVars[scheme];
    const tint = () => app.viewStyle("id:icon")?.backgroundColor;
    expect(tint()).toBe(tokens["pr-open"]);
    await app.press("id:next-0");
    expect(tint()).toBe(tokens["pr-merged"]);
    await app.press("id:next-1");
    expect(tint()).toBe(tokens["status-warning"]);
    await app.press("id:next-2");
    expect(tint()).toBe(tokens["muted-foreground"]);
  });
}
