import { describe, expect, test } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";

const ID = "extensions-page";

describe("installing and limiting an extension", () => {
  test("a picked ZIP is uploaded, and confirming the reinstall sends the same file again as a replacement", async () => {
    const app = await openUnit("extensions-page");
    await app.press(`id:${ID}-add`);
    await app.waitFor(`id:${ID}-add-dialog`);
    await app.press(`id:${ID}-browse-zip`);
    await app.waitUntil(() => probeCount(app, `${ID}:upload:bridge.zip:zip bytes:new`) === 1);
    await app.waitFor(`id:${ID}-reinstall-dialog`);
    await app.press(`id:${ID}-reinstall-confirm`);
    await app.waitUntil(() => probeCount(app, `${ID}:upload:bridge.zip:zip bytes:replace`) === 1);
  });
  test("a picked file that is not a ZIP is refused without an upload", async () => {
    const app = await openUnit("extensions-page", {}, { picked: "bridge.tar" });
    await app.press(`id:${ID}-add`);
    await app.waitFor(`id:${ID}-add-dialog`);
    await app.press(`id:${ID}-browse-zip`);
    await app.waitUntil(() => app.accessibility(`id:${ID}-browse-zip`)?.disabled === false);
    expect(probeCount(app, `${ID}:upload:bridge.tar:zip bytes:new`)).toBe(0);
  });
  test("limiting an extension to a folder saves it and reloads the catalog", async () => {
    const app = await openUnit("extensions-page");
    await app.press(`id:${ID}-card-jira-bridge-card`);
    await app.waitFor(`id:${ID}-detail-folders-field-input`);
    await app.type(`id:${ID}-detail-folders-field-input`, "/work/app");
    await app.press(`id:${ID}-detail-folders-field-add`);
    await app.waitUntil(() => probeCount(app, `${ID}:folders:jira-bridge:/work/app`) === 1);
    await app.waitUntil(() => probeCount(app, `${ID}:reload`) === 1);
  });
});
