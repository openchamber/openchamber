import { expect, open, test } from "nsh/test";

import { probeCount } from "../helpers/open-unit";

test("the chat ends with the workflow that waits for the reader, on the screen, until it is answered", async () => {
  const app = await open("./chat-app.tsx", { platform: "macos", width: 1280, height: 800, host: { params: { case: "workflow-approval" } } });
  await app.waitFor("id:chat-approvals-deploy-approve");
  for (const text of ["Deploy", "Deploys the change", "Publish", "Waiting for you", "Run workflow", "Don't run"]) expect(app.texts()).toContain(text);
  const [card, list, answer] = ["id:chat-approvals-deploy", "id:transcript", "id:transcript-row-t:m2:text:0"].map((id) => app.layout(id));
  if (!card || !list || !answer) throw new Error("the card, the list or the answer is not drawn");
  expect(card.y).toBeGreaterThanOrEqual(answer.y + answer.height);
  expect(card.y + card.height).toBeLessThanOrEqual(list.y + list.height);
  expect([card.x, card.width]).toEqual([answer.x, answer.width]);
  expect(app.layout("id:chat-approvals-child-audit-proposer")?.y).toBeGreaterThanOrEqual(card.y + card.height);
  expect(app.texts()).toContain("Proposed in Release helper");
  expect(app.accessibility("id:chat-approvals-child-audit-card-approve")?.disabled ?? false).toBe(false);
  await app.press("id:decline-run");
  await app.waitUntil(() => app.count("id:chat-approvals-deploy") === 0);
  expect(app.count("id:chat-approvals-child-audit-card")).toBe(1);
});

test("a child chat whose workflows failed to load is not asked again on every session update", async () => {
  const app = await open("./chat-app.tsx", { platform: "macos", width: 1280, height: 800, host: { params: { case: "workflow-approval" } } });
  await app.waitUntil(() => probeCount(app, "workflows.load:offline") === 1);
  await app.press("id:rename-helper");
  await app.waitUntil(() => app.texts().includes("Proposed in Renamed helper"));
  expect(probeCount(app, "workflows.load:offline")).toBe(1);
});
