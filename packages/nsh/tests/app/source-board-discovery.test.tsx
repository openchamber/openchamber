import { expect, open, test } from "nsh/test";

import { t } from "../../src/lib/i18n";

const cases = [
  ["a phone", 390, "ios", { fontSize: 16, lineHeight: 23 }],
  ["a touch tablet", 1024, "ios", { fontSize: 16, lineHeight: 23 }],
  ["a wider touch screen", 1025, "ios", { fontSize: 12.5, lineHeight: 18 }],
  ["a mouse", 1024, "macos", { fontSize: 12.5, lineHeight: 18 }],
] as const;

for (const [name, width, platform, size] of cases) {
  test(`the board without a list writes at React's size for ${name}`, async () => {
    const app = await open("./source-board-discovery-app.tsx", { platform, width, height: 800 });
    for (const [part, text] of [
      ["ready", t("sourceBoard.empty.noSource")],
      ["failed", t("gitView.empty.discoverFailed")],
      ["pending", t("gitView.empty.discoveringRepositories")],
    ]) expect(app.spanStyle(`id:${part}-discovery >> text:${text}`)).toMatchObject(size);
  });
}
