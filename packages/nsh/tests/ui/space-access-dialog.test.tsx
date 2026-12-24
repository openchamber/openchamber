import { describe, expect, test } from "nsh/test";

import { ACCESS_FRAME } from "../../src/ui/space-access-dialog.states";
import { expectHeightsAndFills } from "../helpers/reference-a";
import { openUnit, probeCount } from "../helpers/open-unit";
import reactDark from "../../units/space-access-dialog/react.dark.layout.json";
import reactLight from "../../units/space-access-dialog/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };
const frame = { width: ACCESS_FRAME.width, height: ACCESS_FRAME.height };

describe("SpaceAccessDialog", () => {
  test("the dialog names the space and closes from its footer", async () => {
    const app = await openUnit("space-access-dialog", frame);
    expect(app.shows("id:access")).toBe(true);
    expect(app.texts()).toContain("Access: login-flow");
    await app.press("id:access-close");
    expect(probeCount(app, "access:close")).toBe(1);
  });

  test("each model says what the space can use", async () => {
    const app = await openUnit("space-access-dialog", frame);
    expect(app.accessibility("id:access-model-anthropic-state")?.name).toBe("Has access, key from ANTHROPIC_API_KEY");
    expect(app.accessibility("id:access-model-openai-open")?.name).toBe("Grant access");
    expect(app.accessibility("id:access-model-github-copilot-open")?.name).toBe("Grant access");
    expect(app.shows("id:access-model-local-llm-form")).toBe(true);
    expect(app.count("id:access-model-local-llm-open")).toBe(1);
    expect(app.accessibility("id:access-model-local-llm-open")?.disabled).toBe(true);
  });

  test("giving access opens the key choice and sends the grant once", async () => {
    const app = await openUnit("space-access-dialog", frame);
    await app.press("id:access-model-openai-open");
    expect(app.shows("id:access-model-openai-form")).toBe(true);
    await app.press("id:access-model-openai-submit");
    await app.waitUntil(() => probeCount(app, "access:grant:openai") === 1);
    expect(app.count("id:access-model-openai-form")).toBe(0);
  });

  test("an allowlist lists its domains and opens a new one only when it is a name", async () => {
    const app = await openUnit("space-access-dialog", frame);
    expect(app.shows("id:access-domain-registry.npmjs.org")).toBe(true);
    expect(app.accessibility("id:access-domain-open")?.disabled).toBe(true);
    await app.type("id:access-domain-input", "not a domain");
    await app.press("id:access-domain-open");
    expect(app.shows("id:access-domain-invalid")).toBe(true);
    expect(probeCount(app, "access:openDomain:not a domain")).toBe(0);
  });

  test("blocked connections group by host and reason, newest first, and a listed name can be opened", async () => {
    const app = await openUnit("space-access-dialog", frame);
    expect(app.shows("id:access-attempt-not_on_list-pypi.org-443")).toBe(true);
    expect(app.shows("id:access-attempt-port-example.com-8443")).toBe(true);
    await app.press("id:access-attempt-not_on_list-pypi.org-443-open");
    expect(probeCount(app, "access:openDomain:pypi.org")).toBe(1);
    await app.press("id:access-blocked-refresh");
    expect(probeCount(app, "access:refreshJournal")).toBe(1);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`the dialog has React's heights and fills (${scheme})`, async () => {
      // React read its layout on a page 800 px high, and the dialog is at most 80% of the window.
      const app = await openUnit("space-access-dialog", { ...frame, height: 800, colorScheme: scheme });
      expectHeightsAndFills(app, reference[scheme], ["access", "access-models", "access-network-section", "access-blocked-section"]);
    });
  }
});
