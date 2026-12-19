import { describe, expect, test } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";

const ENV = "environment-variables-editor-base";
const envRow = (name: string) => `${ENV}-row-${name}`;

describe("a settings form keeps what is typed while its data refreshes", () => {
  test("a variable added elsewhere keeps the half-typed name, the value and an open replacement", async () => {
    const app = await openUnit("environment-variables-editor", {}, { refresh: "true" });
    await app.press(`id:${envRow("GITHUB_TOKEN")}-replace`);
    await app.type(`id:${envRow("GITHUB_TOKEN")}-new-value`, "ghp_half");
    await app.type(`id:${ENV}-name`, "EDITOR");
    await app.type(`id:${ENV}-value`, "vi");
    await app.press("id:refresh");
    await app.waitFor(`id:${envRow("AAA_NEW")}`);
    expect(app.value(`id:${envRow("GITHUB_TOKEN")}-new-value`)).toBe("ghp_half");
    expect(app.value(`id:${ENV}-name`)).toBe("EDITOR");
    expect(app.value(`id:${ENV}-value`)).toBe("vi");
  });
  test("a catalog reload keeps an open integration card and its half-typed token", async () => {
    const app = await openUnit("guest-integrations-section", {}, { refresh: "true" });
    const card = "guests-ltr-issue-desk";
    await app.press(`id:${card}-trigger`);
    await app.waitFor(`id:${card}-token`);
    await app.type(`id:${card}-username`, "dev");
    await app.type(`id:${card}-token`, "half-typed");
    await app.type(`id:${card}-setting-baseUrl`, "/v2");
    await app.press("id:refresh");
    await app.waitFor("id:guests-ltr-late-arrival");
    expect(app.value(`id:${card}-username`)).toBe("dev");
    expect(app.value(`id:${card}-token`)).toBe("half-typed");
    expect(app.value(`id:${card}-setting-baseUrl`)).toContain("/v2");
  });
  test("a page opened at a requested section stays there when the shell updates", async () => {
    const app = await openUnit("settings-view-refresh");
    await app.press("id:jump");
    await app.waitUntil(() => probeCount(app, "settings-view:mount:voice") > 0);
    await app.press("id:refresh");
    expect(app.texts()).toContain("requested section");
    expect(probeCount(app, "settings-view:mount:voice")).toBe(1);
  });
  test("new shell data leaves the open page and its half-typed field in place", async () => {
    const app = await openUnit("settings-view-refresh");
    await app.type("id:draft", "half");
    await app.press("id:refresh");
    expect(app.value("id:draft")).toBe("half");
    expect(probeCount(app, "settings-view:mount:about")).toBe(1);
  });
  test("a page on an enterprise machine is locked, and the machine's refresh keeps a half-typed field", async () => {
    const app = await openUnit("settings-view-refresh", {}, { machine: "true" });
    expect(app.texts()).toContain("Studio 0");
    await app.type("id:draft", "half");
    await app.press("id:refresh");
    await app.waitFor("Studio 1");
    expect(app.value("id:draft")).toBe("half");
    expect(probeCount(app, "settings-view:mount:about")).toBe(1);
  });
  for (const mobile of ["false", "true"]) {
    test(`a new settings object with the same isMobile (${mobile}) keeps the typed text and the focus`, async () => {
      const app = await openUnit("settings-view-refresh", {}, { mobile, typing: "refreshes" });
      await app.press("id:jump");
      await app.waitFor("id:draft");
      await app.waitUntil(() => probeCount(app, "settings-view:mount:voice") > 0);
      await app.type("id:draft", "a");
      for (const key of ["b", "c"]) await app.keyboard.press(key);
      expect(app.value("id:draft")).toBe("abc");
      expect(probeCount(app, "settings-view:mount:voice")).toBe(1);
    });
  }
});
