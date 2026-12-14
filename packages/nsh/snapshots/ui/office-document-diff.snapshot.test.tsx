import os from "os";
import { expect, test } from "nsh/test";

import reactDark from "../../units/office-document-diff/react.dark.layout.json";
import reactLight from "../../units/office-document-diff/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`office-document-diff fixture, ${scheme}`, async () => {
    const app = await openUnit("office-document-diff", {
      colorScheme: scheme,
      width: Math.ceil(react.root.width),
      height: Math.ceil(react.root.height),
    });
    await app.waitFor("id:office-document-diff-loading-label");
    await app.waitFor("id:office-document-diff-text-modified");
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!headless(app)) await app.screenshot(`units/office-document-diff/${os.platform()}.${scheme}.png`);
  });
}
