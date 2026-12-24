import { expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { openUnit } from "../helpers/open-unit";

test("the search and rename fields keep the keyboard from one letter to the next", async () => {
  const app = await openUnit("agents-sidebar", {}, { state: "agents-mixed" });
  const search = `label:${t("settings.common.sidebar.searchPlaceholder")}`;
  await app.type(search, "d");
  for (const letter of "oc") await app.keyboard.press(letter);
  expect(app.value(search)).toBe("doc");
  await app.keyboard.press("escape");
  await app.rightClick("id:agents-mixed-agent-review");
  await app.press("id:agents-mixed-agent-review-context-rename");
  await app.type("id:agents-mixed-rename-input", "a");
  await app.keyboard.press("b");
  expect(app.value("id:agents-mixed-rename-input")).toBe("reviewab");
});

test("a rename writes to the project it started in after another project opens", async () => {
  const app = await openUnit("agents-sidebar", {}, { state: "agents-mixed", actions: "slow" });
  await app.rightClick("id:agents-mixed-agent-review");
  await app.press("id:agents-mixed-agent-review-context-rename");
  await app.type("id:agents-mixed-rename-input", "er");
  await app.press("id:agents-mixed-rename-confirm");
  await app.press(t("settings.common.actions.cancel"));
  await app.press("id:agents-sidebar-other-project");
  await app.press("id:agents-sidebar-release");
  await app.waitUntil(() => Boolean(app.storage()["agent-delete"]));
  expect(JSON.parse(app.storage()["agent-create"])).toEqual({ name: "reviewer", scope: "project", directory: "/project" });
  expect(JSON.parse(app.storage()["agent-delete"])).toEqual({ name: "review", scope: "project", directory: "/project" });
});

test("disabling the agent that was open clears the selection once the save ends", async () => {
  const app = await openUnit("agents-sidebar", {}, { state: "agents-mixed", actions: "slow" });
  await app.rightClick("id:agents-mixed-agent-review");
  await app.press("id:agents-mixed-agent-review-context-disable");
  await app.press("id:agents-mixed-agent-docs-select");
  expect(app.storage()["selected-agent"]).toBe(JSON.stringify("docs"));
  await app.press("id:agents-sidebar-release");
  await app.waitUntil(() => app.storage()["selected-agent"] === "null");
});
