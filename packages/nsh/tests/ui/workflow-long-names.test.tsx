import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { t } from "../../src/lib/i18n";

const end = (app: App, selector: string) => {
  const box = app.layout(selector);
  if (!box) throw new Error(`${selector} is not drawn`);
  return box.x + box.width;
};

test("a long workflow name in History leaves room for its mark and count", async () => {
  const app = await open("./workflow-long-names-app.tsx", { platform: "ios", width: 390, height: 844 });
  expect(end(app, `text:${t("workflows.panel.nav.notSaved")}`)).toBeLessThan(end(app, "id:history"));
});

test("a long phase and model leave room for what the phase cost", async () => {
  const app = await open("./workflow-long-names-app.tsx", { platform: "ios", width: 390, height: 844 });
  const spend = app.texts().find((text) => text.includes("$0.42"));
  if (!spend) throw new Error("the phase shows no cost");
  expect(end(app, `text:${spend}`)).toBeLessThan(end(app, "id:agents"));
});
