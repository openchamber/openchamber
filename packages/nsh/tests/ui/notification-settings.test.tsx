import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import reactDark from "../../units/notification-settings/react.dark.layout.json";
import reactLight from "../../units/notification-settings/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const P = "notification-settings";
const BASE = `${P}-base`;

describe("NotificationSettings", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every part is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(P, { colorScheme: scheme });
      for (const node of react.nodes) {
        if (!node.testID || !node.testID.startsWith(`${P}-`)) continue;
        expectReactBox({ id: node.testID, height: app.layout(`id:${node.testID}`)?.height, fill: app.viewStyle(`id:${node.testID}`)?.backgroundColor ?? null }, {
          id: node.testID, height: node.bounds.height, fill: node.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(P);
    // CSS capitalizes the templates' names and leaves textContent as written.
    const names = ["completion", "Work looks done", "Waiting on you", "Subagent completion", "error", "question"];
    const capitalized = (name: string) => name.replace(/(^| )\w/g, (letter) => letter.toUpperCase());
    expectReactTexts(app, reactLight.nodes.map((node: { testID: string | null; text: string | null }) => node.testID?.endsWith("-templates")
      ? { ...node, text: names.reduce((text, name) => text.replace(`${name}Title`, `${capitalized(name)}Title`), node.text ?? "") }
      : node));
  });

  test("with notifications on and allowed, the events, push and templates sections show", async () => {
    const app = await openUnit(P);
    for (const section of ["delivery", "events", "push", "templates"]) expect(app.shows(`id:${BASE}-${section}`)).toBe(true);
    expect(app.texts()).toContain(t("settings.notifications.page.events.title"));
    expect(app.texts().some((text) => text.includes("{last_message}"))).toBe(true);
  });

  test("a browser lists every event and six templates", async () => {
    const app = await openUnit(P);
    for (const row of ["completion", "work-done", "waiting-on-you", "pull-requests", "subtasks", "errors", "questions"]) {
      expect(app.count(`id:${BASE}-${row}`)).toBe(1);
    }
    for (const event of ["completion", "workDone", "waitingOnYou", "subtask", "error", "question"]) {
      expect(app.count(`id:${BASE}-template-${event}`)).toBe(1);
    }
  });

  test("turning notifications off hides the events and templates", async () => {
    const app = await openUnit(P);
    await app.press(`id:${BASE}-enable`);
    await app.waitFor(`id:${BASE}-events`, { state: "gone" });
    expect(app.count(`id:${BASE}-templates`)).toBe(0);
    expect(app.texts()).toContain(t("settings.notifications.page.delivery.permissionGrantedButDisabled"));
  });

  test("muting mobile push while the desktop is active is kept in the shared settings", async () => {
    const app = await openUnit(P);
    const row = `id:${BASE}-desktop-active`;
    const before = app.accessibility(row)?.pressed;
    await app.press(row);
    await app.waitUntil(() => app.accessibility(row)?.pressed !== before);
    expect(app.accessibility(`id:notification-settings-narrow-desktop-active`)?.pressed).toBe(app.accessibility(row)?.pressed);
  });

  test("the push switch subscribes once", async () => {
    const app = await openUnit(P);
    await app.press(`id:${BASE}-push-enable`);
    await app.waitUntil(() => probeCount(app, `${BASE}:pushEnable`) === 1);
    expect(probeCount(app, `${BASE}:pushDisable`)).toBe(0);
  });

  test("a template's placeholder is React's default text", async () => {
    const app = await openUnit(P);
    expect(app.count(`id:${BASE}-template-error-title >> label:${t("settings.notifications.page.template.field.title")}`)).toBe(1);
  });

  test("only extensions allowed to notify get a switch, with what was saved", async () => {
    const app = await openUnit(P, { height: 6000 }, { extensions: "true" });
    await app.waitFor(`id:${BASE}-extensions`);
    expect(app.count(`id:${BASE}-extensions-loud`)).toBe(1);
    expect(app.count(`id:${BASE}-extensions-muted`)).toBe(1);
    expect(app.count(`id:${BASE}-extensions-silent`)).toBe(0);
    expect(app.accessibility(`id:${BASE}-extensions-loud`)?.pressed).toBe("true");
    expect(app.accessibility(`id:${BASE}-extensions-muted`)?.pressed).toBe("false");
  });

  test("without such an extension the section is not there", async () => {
    const app = await openUnit(P, { height: 6000 });
    expect(app.count(`id:${BASE}-extensions`)).toBe(0);
  });
});
