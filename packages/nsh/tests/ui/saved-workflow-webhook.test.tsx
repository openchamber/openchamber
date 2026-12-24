import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import {
  savedWorkflowWebhookStates,
  webhookTriggerLineStates,
  webhookWarningStates,
} from "../../src/ui/saved-workflow-webhook.states";
import reactDark from "../../units/saved-workflow-webhook/react.dark.layout.json";
import reactLight from "../../units/saved-workflow-webhook/react.light.layout.json";
import { expectReactTexts } from "../helpers/react-text";
import { openUnit, pressDisabled, probeCount } from "../helpers/open-unit";
import { expectReactHeightAroundLines } from "../helpers/wrapped-text";

const webhookParts = [
  "address", "address-copy", "direct", "direct-copy", "hint", "secret", "secret-value", "secret-toggle", "secret-copy",
  "secret-replace", "secret-input", "secret-save", "secret-hint", "relay-error", "github", "rotate", "log", "log-toggle",
];

const ids = [
  ...[...webhookTriggerLineStates, ...webhookWarningStates].flatMap(({ id }) => [id, `${id}-text`, `${id}-read-only`]),
  ...savedWorkflowWebhookStates.flatMap(({ id }) => [id, ...webhookParts.map((part) => `${id}-${part}`)]),
];

const warnings = new Set(webhookWarningStates.map(({ id }) => id));
const panels = new Set(savedWorkflowWebhookStates.map(({ id }) => id));
const panelTexts = ["hint", "relay-error"];

const RELAY = "saved-workflow-webhook-relay";
const REGISTERED = "saved-workflow-webhook-registered";

describe("SavedWorkflowWebhook", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("saved-workflow-webhook", { colorScheme: scheme });
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        // Warnings, hints and errors wrap at 17 a line, and a panel grows by the ones in it.
        const wraps = warnings.has(id.replace(/-text$/, "")) || panelTexts.some((part) => id.endsWith(`-${part}`));
        const texts = panels.has(id) ? panelTexts.map((part) => `${id}-${part}`).filter((text) => react.nodes.some(({ testID }) => testID === text)) : [];
        expectReactHeightAroundLines(app, react.nodes, id, {
          lines: wraps ? [17] : [],
          inside: texts.map((text) => expectReactHeightAroundLines(app, react.nodes, text, { lines: [17] })),
        });
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected.background });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("saved-workflow-webhook");
    expectReactTexts(app, reactLight.nodes);
  });

  test("the trigger line names the service and its events, and says when agents only read", async () => {
    const app = await openUnit("saved-workflow-webhook");
    const texts = app.texts();
    expect(texts).toContain("Webhook from GitHub: pull_request.opened");
    expect(texts).toContain("Webhook from any service");
    expect(texts).toContain("Webhook from GitLab");
    expect(app.count("id:saved-workflow-webhook-trigger-read-only-read-only")).toBe(1);
    expect(app.count("id:saved-workflow-webhook-trigger-events-read-only")).toBe(0);
  });

  test("the secret is masked until shown, and the toggle's label follows it", async () => {
    const app = await openUnit("saved-workflow-webhook");
    const toggle = `id:${RELAY}-secret-toggle`;
    expect(app.texts()).not.toContain("whsec_4c9a1f7e2b8d6a3f");
    expect(app.accessibility(toggle)?.role).toBe("button");
    expect(app.accessibility(toggle)?.label).toBe("Show the secret");
    await app.press(toggle);
    expect(app.texts()).toContain("whsec_4c9a1f7e2b8d6a3f");
    expect(app.accessibility(toggle)?.label).toBe("Hide the secret");
    await app.press(toggle);
    expect(app.accessibility(toggle)?.label).toBe("Show the secret");
  });

  test("each copy button copies its own value once", async () => {
    const app = await openUnit("saved-workflow-webhook");
    expect(app.accessibility(`id:${RELAY}-address-copy`)?.label).toBe("Copy the address");
    expect(app.accessibility(`id:${RELAY}-secret-copy`)?.label).toBe("Copy the secret");
    await app.press(`id:${RELAY}-address-copy`);
    await app.press(`id:${RELAY}-direct-copy`);
    await app.press(`id:${RELAY}-secret-copy`);
    await app.waitUntil(() => probeCount(app, `${RELAY}:copy:whsec_4c9a1f7e2b8d6a3f`) === 1);
    expect(probeCount(app, `${RELAY}:copy:https://relay.openchamber.dev/hook/9f2c1e7a4b6d8f0a3c5e`)).toBe(1);
    expect(probeCount(app, `${RELAY}:copy:/api/openchamber/workflows/webhook/9f2c1e7a4b6d8f0a3c5e`)).toBe(1);
  });

  test("rotating asks first, and only a confirmed rotation replaces the address and reloads", async () => {
    const app = await openUnit("saved-workflow-webhook");
    await app.press(`id:${RELAY}-rotate`);
    await app.waitFor(`id:${RELAY}-confirm-popup`);
    expect(app.texts()).toContain("Replace the webhook address of triage?");
    await app.press(`id:${RELAY}-confirm-decline`);
    await app.waitFor(`id:${RELAY}-confirm-popup`, { state: "gone" });
    expect(probeCount(app, `${RELAY}:rotate`)).toBe(0);
    await app.press(`id:${REGISTERED}-rotate`);
    await app.waitFor(`id:${REGISTERED}-confirm-popup`);
    expect(app.texts()).toContain("The old address and secret stop working at once. The webhook on openchamber/openchamber gets the new ones.");
    await app.press(`id:${REGISTERED}-confirm-action`);
    await app.waitUntil(() => probeCount(app, `${REGISTERED}:reload`) === 1);
    expect(probeCount(app, `${REGISTERED}:rotate`)).toBe(1);
  });

  test("GitHub registration is offered for a GitHub trigger, names its repository, and needs the relay", async () => {
    const app = await openUnit("saved-workflow-webhook");
    expect(app.texts()).toContain("Register on GitHub");
    expect(app.texts()).toContain("Update on openchamber/openchamber");
    expect(app.enabled("id:saved-workflow-webhook-no-relay-github")).toBe(false);
    await pressDisabled(app, "id:saved-workflow-webhook-no-relay-github");
    expect(probeCount(app, "saved-workflow-webhook-no-relay:github")).toBe(0);
    expect(app.count("id:saved-workflow-webhook-relay-error-github")).toBe(0);
    await app.press(`id:${RELAY}-github`);
    await app.waitUntil(() => probeCount(app, `${RELAY}:reload`) === 1);
    expect(probeCount(app, `${RELAY}:github`)).toBe(1);
  });

  test("a secret the service shows is pasted, and Save waits for eight characters", async () => {
    const app = await openUnit("saved-workflow-webhook");
    const id = "saved-workflow-webhook-secret-needed";
    expect(app.enabled(`id:${id}-secret-save`)).toBe(false);
    await app.type(`id:${id}-secret-input`, "short");
    expect(app.enabled(`id:${id}-secret-save`)).toBe(false);
    await app.type(`id:${id}-secret-input`, "-and-long");
    expect(app.enabled(`id:${id}-secret-save`)).toBe(true);
    await app.press(`id:${id}-secret-save`);
    await app.waitUntil(() => probeCount(app, `${id}:reload`) === 1);
    expect(probeCount(app, `${id}:secret:short-and-long`)).toBe(1);
  });

  test("a pasted secret can be replaced, and a generic webhook has no secret", async () => {
    const app = await openUnit("saved-workflow-webhook");
    const id = "saved-workflow-webhook-secret-pasted";
    expect(app.accessibility(`id:${id}-secret-replace`)?.label).toBe("Paste a new secret");
    await app.press(`id:${id}-secret-replace`);
    await app.waitFor(`id:${id}-secret-input`);
    expect(app.count("id:saved-workflow-webhook-generic-secret")).toBe(0);
    expect(app.count("id:saved-workflow-webhook-relay-secret-replace")).toBe(0);
  });

  test("the delivery log opens to its entries, with known outcomes translated and unknown ones as sent", async () => {
    const app = await openUnit("saved-workflow-webhook");
    const toggle = `id:${RELAY}-log-toggle`;
    expect(app.texts()).toContain("Recent deliveries (4)");
    expect(app.texts()).toContain("No deliveries yet.");
    expect(app.accessibility(toggle)?.expanded).toBe(false);
    expect(app.count(`id:${RELAY}-log-list`)).toBe(0);
    await app.press(toggle);
    expect(app.accessibility(toggle)?.expanded).toBe(true);
    for (const index of [0, 1, 2, 3]) expect(app.count(`id:${RELAY}-log-entry-${index}`)).toBe(1);
    const texts = app.texts();
    for (const text of ["Started a run", "Refused", "Too many at once", "custom-outcome", "issues.opened · 5 in a minute"]) expect(texts).toContain(text);
  });

  test("a webhook not yet made or blocked by policy says so", async () => {
    const app = await openUnit("saved-workflow-webhook");
    const texts = app.texts();
    expect(texts).toContain("Turn it on to get its webhook address.");
    expect(texts).toContain("Your organization does not allow webhooks on this machine.");
    expect(texts).toContain("The relay could not be reached: connect ETIMEDOUT 203.0.113.7:443 after three attempts over the last ten minutes");
  });
});
