import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { workStatusPinnedSectionStates } from "../../src/ui/work-status-pinned-section.states";
import reactDark from "../../units/work-status-pinned-section/react.dark.layout.json";
import reactLight from "../../units/work-status-pinned-section/react.light.layout.json";
import { PROBE_KEY } from "../../harness/probe";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...workStatusPinnedSectionStates];
const BASE = "work-status-pinned-section-base";

describe("WorkStatusPinnedSection", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("work-status-pinned-section", { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("work-status-pinned-section");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("a section titled Pinned messages lists each pin's first text, Markdown stripped", async () => {
    const app = await openUnit("work-status-pinned-section");
    const texts = app.texts();
    expect(texts).toContain("Pinned messages");
    expect(texts).toContain("Ship the fix behind the flag first");
    expect(texts).toContain("Ask before touching the public API");
    expect(texts).toContain("Plan Use bun run check const x = 1; then commit");
  });

  test("a child renders only its own pin", async () => {
    const app = await openUnit("work-status-pinned-section");
    const texts = app.texts();
    expect(texts).toContain("Child pin");
    expect(texts).not.toContain("Parent pin");
    expect(app.count("id:work-status-pinned-section-child-unpin-0")).toBe(1);
    expect(app.count("id:work-status-pinned-section-child-unpin-1")).toBe(0);
  });

  test("an unresolved pin is fetched from the displayed session and shows the loaded text", async () => {
    const app = await openUnit("work-status-pinned-section");
    await app.waitUntil(() => app.texts().includes("Loaded pin text"));
    expect(probeCount(app, "getSessionMessage:ses_pinfetched:msg_fetched")).toBe(1);
    expect(app.texts().some((text) => text.includes("ses_pinfetched"))).toBe(false);
  });

  test("a missing message keeps the neutral label and is read only from the displayed session", async () => {
    const app = await openUnit("work-status-pinned-section");
    await app.waitUntil(() => probeCount(app, "getSessionMessage:ses_pinunavailable:msg_unavailable") === 1);
    const calls = (app.storage()[PROBE_KEY] ?? "").split("\n").filter((call) => call.startsWith("getSessionMessage:"));
    expect(calls.filter((call) => call.endsWith(":msg_unavailable"))).toEqual(["getSessionMessage:ses_pinunavailable:msg_unavailable"]);
    expect(calls.some((call) => call.endsWith(":msg_base1") || call.endsWith(":msg_parentpin"))).toBe(false);
    expect(app.texts()).toContain("Pinned message");
  });

  test("a fetched text part of another session or message is not shown", async () => {
    const app = await openUnit("work-status-pinned-section");
    await app.waitUntil(() => probeCount(app, "getSessionMessage:ses_pinforeign:msg_foreign") === 1);
    const texts = app.texts();
    expect(texts).not.toContain("Parent text");
    expect(texts).not.toContain("Other message text");
    expect(app.accessibility("id:work-status-pinned-section-fetched-foreign")).not.toBeNull();
  });

  test("an available label keeps its session reference verbatim", async () => {
    const app = await openUnit("work-status-pinned-section");
    expect(app.texts()).toContain("ses_e80c83bb1ffecbp9ZwWXhL0ruD also done. this is crazy");
  });

  test("Tab reaches the row, then its unpin button; Return reveals and Space unpins", async () => {
    const app = await openUnit("work-status-pinned-section");
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    expect(probeCount(app, `${BASE}:requestMessageFocus:msg_base1`)).toBe(1);
    expect(probeCount(app, `${BASE}:setContextObligatoryMessage:msg_base1:false`)).toBe(0);
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(probeCount(app, `${BASE}:setContextObligatoryMessage:msg_base1:false`)).toBe(1);
    expect(probeCount(app, `${BASE}:requestMessageFocus:msg_base1`)).toBe(1);
  });

  test("a reveal in flight shows the loader on that row only", async () => {
    const app = await openUnit("work-status-pinned-section");
    expect(app.texts()).toContain("Jump target that is loading");
    expect(app.count("id:work-status-pinned-section-in-flight-loader-0")).toBe(1);
    expect(app.count(`id:${BASE}-loader-0`)).toBe(0);
    expect(app.count(`id:${BASE}-loader-1`)).toBe(0);
  });

  test("an unresolved pin shows the neutral label, never the session id", async () => {
    const app = await openUnit("work-status-pinned-section");
    const texts = app.texts();
    expect(texts).toContain("Pinned message");
    expect(texts.some((text) => text.includes("ses_pinunavailable"))).toBe(false);
  });

  test("the global session record covers a session the directory has not delivered", async () => {
    const app = await openUnit("work-status-pinned-section");
    expect(app.texts()).toContain("Global pin text");
  });

  test("a session without pins draws nothing and reports no presence", async () => {
    const app = await openUnit("work-status-pinned-section");
    expect(app.count("id:work-status-pinned-section-empty")).toBe(0);
    expect(probeCount(app, "work-status-pinned-section-empty:presence:pinned:true")).toBe(0);
    expect(probeCount(app, `${BASE}:presence:pinned:true`)).toBe(1);
  });

  test("pressing a row reveals its message once and leaves the work status", async () => {
    const app = await openUnit("work-status-pinned-section");
    await app.press("text:Ship the fix behind the flag first");
    expect(probeCount(app, `${BASE}:requestMessageFocus:msg_base1`)).toBe(1);
    expect(probeCount(app, `${BASE}:leaveWorkStatus`)).toBe(1);
    expect(probeCount(app, `${BASE}:setContextObligatoryMessage:msg_base1:false`)).toBe(0);
  });

  test("the pin button unpins once without revealing the message", async () => {
    const app = await openUnit("work-status-pinned-section");
    await app.press(`id:${BASE}-unpin-0`);
    expect(probeCount(app, `${BASE}:setContextObligatoryMessage:msg_base1:false`)).toBe(1);
    expect(probeCount(app, `${BASE}:requestMessageFocus:msg_base1`)).toBe(0);
    expect(probeCount(app, `${BASE}:leaveWorkStatus`)).toBe(0);
  });

  test("a failed unpin frees the button again", async () => {
    const app = await openUnit("work-status-pinned-section");
    await app.press("id:work-status-pinned-section-long-unpin-0");
    await app.waitUntil(() => app.enabled("id:work-status-pinned-section-long-unpin-0"));
    expect(probeCount(app, "work-status-pinned-section-long:setContextObligatoryMessage:msg_long:false")).toBe(1);
  });

  test("the unpin control is a button named Unpin message, the row is named Go to message", async () => {
    const app = await openUnit("work-status-pinned-section");
    const unpin = app.accessibility(`id:${BASE}-unpin-0`);
    expect(unpin?.role).toBe("button");
    expect(unpin?.name).toBe("Unpin message");
    expect(app.count("label:Go to message")).toBeGreaterThan(0);
  });
});
