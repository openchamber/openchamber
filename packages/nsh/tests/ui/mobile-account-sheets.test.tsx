import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import {
  mobileAccountSheetsIds as ids,
  mobileAccountSheetsStates as states,
} from "../../src/ui/mobile-account-sheets.states";
import interactions from "../../units/mobile-account-sheets/interactions.json";
import reactDark from "../../units/mobile-account-sheets/react.dark.layout.json";
import reactLight from "../../units/mobile-account-sheets/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const selector = (id: string) => `id:${id}`;
const notificationTitle = "Turn on notifications?";
const setupTitle = "Set up sync for your account to connect";

describe("MobileAccountSheets", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state entry has React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("mobile-account-sheets", { colorScheme: scheme });
      for (const id of [...states.map((state) => state.id), ids.closed]) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect(expected).toBeDefined();
        expect(app.count(selector(id))).toBe(1);
        expectReactBox({ id, height: app.layout(selector(id))?.height, fill: app.viewStyle(selector(id))?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's fixture text and mounts no dialogs when both prompts are empty", async () => {
    const app = await openUnit("mobile-account-sheets");
    const texts = app.texts();
    const referenceTexts = reactLight.nodes.filter((node: { text?: string }) => node.text);
    expect(referenceTexts.length).toBeGreaterThan(0);
    for (const node of referenceTexts) expect(texts).toContain(node.text);
    expect(app.count("role:dialog")).toBe(0);
  });

  for (const { id, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit("mobile-account-sheets", id.startsWith("both-") ? { width: 320 } : {});
      for (const step of steps) {
        if (step.press) await app.press(selector(step.press));
        if ("hover" in step && step.hover) await app.hover(selector(step.hover));
        if (step.waitFor) await app.waitUntil(() => app.shows(selector(step.waitFor)));
        if ("key" in step && step.key === "Escape") await app.keyboard.press("escape");
        if (step.press === "mobile-account-sheets-enrolment") {
          expect(app.accessibility(selector(ids.keys))).toMatchObject({
            role: "dialog", name: "Add this device to your account to connect",
          });
          expect(app.accessibility("id:panel-close")).toMatchObject({ role: "button", name: "Close", disabled: false });
        }
      }

      switch (id) {
        case "setup-open":
          expect(app.accessibility(selector(ids.keys))).toMatchObject({ role: "dialog", name: setupTitle });
          expect(app.shows(selector(ids.notifications))).toBe(false);
          break;
        case "enrolment-close":
          expect(probeCount(app, "keys:finish:false")).toBe(1);
          expect(probeCount(app, "keys:finish:true")).toBe(0);
          break;
        case "notifications-open":
          expect(app.accessibility(selector(ids.notifications))).toMatchObject({ role: "dialog", name: notificationTitle });
          expect(app.accessibility(selector(ids.notNow))).toMatchObject({ role: "button", name: "Not now", disabled: false });
          expect(app.accessibility(selector(ids.turnOn))).toMatchObject({ role: "button", name: "Turn on", disabled: false });
          expect(app.accessibility("id:panel-close")).toMatchObject({ role: "button", name: "Close", disabled: false });
          break;
        case "notifications-decline":
          expect(probeCount(app, "ask:decline")).toBe(1);
          expect(probeCount(app, "ask:clear")).toBe(1);
          expect(probeCount(app, "ask:turn-on")).toBe(0);
          break;
        case "notifications-busy":
          expect(app.accessibility(selector(ids.turnOn))).toMatchObject({ role: "button", name: "Turn on", disabled: true });
          await expect(app.press(selector(ids.turnOn))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
          expect(probeCount(app, "ask:turn-on")).toBe(1);
          expect(probeCount(app, "ask:clear")).toBe(0);
          expect(app.accessibility(selector(ids.notNow))?.disabled).toBe(false);
          break;
        case "notifications-enabled":
        case "notifications-permission-error":
          expect(probeCount(app, "ask:turn-on")).toBe(1);
          expect(probeCount(app, "ask:clear")).toBe(1);
          expect(probeCount(app, "ask:decline")).toBe(0);
          break;
        case "notifications-blocked":
          await app.waitUntil(() => !app.shows(selector(ids.turnOn)));
          expect(app.shows(selector(ids.notifications))).toBe(true);
          expect(probeCount(app, "ask:turn-on")).toBe(1);
          expect(probeCount(app, "ask:decline")).toBe(1);
          expect(probeCount(app, "ask:blocked:true")).toBe(1);
          expect(probeCount(app, "ask:clear")).toBe(0);
          break;
        case "both-escape":
        case "both-escape-twice":
          expect(app.shows(selector(ids.notifications))).toBe(false);
          expect(app.shows(selector(ids.keys))).toBe(id === "both-escape");
          expect(probeCount(app, "ask:decline")).toBe(1);
          expect(probeCount(app, "keys:finish:false")).toBe(id === "both-escape" ? 0 : 1);
          break;
        case "blocked-arabic":
          expect(app.accessibility(selector(ids.notifications))).toMatchObject({ role: "dialog", name: "تشغيل الإشعارات؟" });
          expect(app.shows(selector(ids.turnOn))).toBe(false);
          expect(app.accessibility(selector(ids.notNow))).toMatchObject({ role: "button", name: "ليس الآن", disabled: false });
          break;
        default:
          throw new Error(`Missing assertions for ${id}`);
      }
    });
  }
});
