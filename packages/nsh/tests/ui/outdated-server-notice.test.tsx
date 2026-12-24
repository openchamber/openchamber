import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { noticeCommand, noticeError, noticeID, outdatedServerNoticeStates } from "../../src/ui/outdated-server-notice.states";
import interactions from "../../units/outdated-server-notice/interactions.json";
import reactDark from "../../units/outdated-server-notice/react.dark.layout.json";
import reactLight from "../../units/outdated-server-notice/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  effectiveOpacity: number;
  text?: string | null;
  states?: { hover?: { background: string | null } };
};

const target = (name: string) => `id:${noticeID(name)}`;
const title = "Потрібно оновити сервер";
const update = "Оновити сервер";
const checking = "Перевіряємо сервер...";
const unavailable = "Сервер не запропонував оновлення, яке може встановити сам.";
const manual = "Щоб оновити вручну, виконайте це на сервері й перезапустіть там OpenChamber:";
const installLabel = "Оновити зараз";
const dialogLabel = "Оновлення доступне";

async function openNotice(scheme: "light" | "dark" = "light") {
  const app = await openUnit("outdated-server-notice", { colorScheme: scheme, height: 1400 });
  await app.waitFor(target("rtl-command"));
  return app;
}

async function play(app: App, name: string) {
  const interaction = interactions.find(({ id }) => id === noticeID(name));
  if (!interaction) throw new Error(`Missing interaction: ${name}`);
  for (const step of interaction.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
    else if ("key" in step && step.key) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
  }
}

describe("OutdatedServerNotice", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`draws each state with React's height, fill and opacity (${scheme})`, async () => {
      const app = await openNotice(scheme);
      const nodes: ReferenceNode[] = react.nodes;
      for (const { id, checked, result } of outdatedServerNoticeStates) {
        const ids = [id, `${id}-check`, `${id}-${checked && result === "pending" ? "checking" : "download"}-icon`];
        if (checked && result !== "pending") {
          ids.push(`${id}-manual`);
          if (!("info" in result) || (result.info.installBlocked !== "opencode-version" && result.info.installBlocked !== "desktop-host")) {
            ids.push(`${id}-command`);
          }
        }
        for (const testID of ids) {
          const expected = nodes.find((node) => node.testID === testID);
          if (!expected) throw new Error(`React did not draw ${testID}`);
          const selector = `id:${testID}`;
          const style = app.viewStyle(selector);
          expectReactBox({ testID, height: app.layout(selector)?.height, fill: style?.backgroundColor ?? null, opacity: style?.effectiveOpacity }, {
            testID, height: expected.bounds.height, fill: expected.background, opacity: expected.effectiveOpacity,
          });
        }
      }
    });

    test(`takes React's hover fill without firing the check (${scheme})`, async () => {
      const app = await openNotice(scheme);
      const nodes: ReferenceNode[] = react.nodes;
      const expected = nodes.find((node) => node.testID === noticeID("base-check"))?.states?.hover?.background;
      expect(expected).toBeTruthy();
      await play(app, "hover");
      expectReactBox({ id: target("base-check"), hover: app.viewStyle(target("base-check"))?.backgroundColor ?? null }, {
        id: target("base-check"), hover: expected,
      });
      expect(probeCount(app, noticeID("base-check"))).toBe(0);
    });
  }

  test("renders the translated notice and the exact fallback for each server result", async () => {
    const app = await openNotice();
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
    expect(app.accessibility(target("base-title"))).toMatchObject({ role: "header", name: title, level: 1 });
    expect(app.accessibility(target("narrow-description"))?.name).toContain("1.9.0-canary.20261208.9");
    expect(texts).toContain(unavailable);
    expect(texts).toContain(noticeError);
    expect(texts).toContain(manual);
    expect(texts).toContain("OpenChamber 2.9.0 потребує OpenCode 2.2.0. На цьому сервері 2.0.0. Спершу оновіть OpenCode.");
    expect(texts).toContain("Доступний OpenChamber 2.9.0. Оновіть його на комп’ютері, де він працює.");
    expect(app.count(target("opencode-blocked-command"))).toBe(0);
    expect(app.count(target("desktop-blocked-command"))).toBe(0);
    expect(app.shows(`${target("empty-error")} >> text:${noticeError}`)).toBe(false);
    expect(app.shows(`${target("no-update-command")} >> text:openchamber update`)).toBe(true);
    expect(app.shows(`${target("rtl-command")} >> text:${noticeCommand}`)).toBe(true);
  });

  test("starts one check, labels the disabled button and ignores another press", async () => {
    const app = await openNotice();
    expect(app.accessibility(target("pending-press-check"))).toMatchObject({ role: "button", name: update, disabled: false });
    await play(app, "while-checking");
    expect(app.accessibility(target("pending-press-check"))).toMatchObject({ role: "button", name: checking, disabled: true });
    await expect(app.press(target("pending-press-check"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, noticeID("pending-press-check"))).toBe(1);
    expect(app.count(target("pending-press-manual"))).toBe(0);
  });

  test("a completed check without an update restores the button and shows the manual command", async () => {
    const app = await openNotice();
    await play(app, "manual-after-press");
    expect(probeCount(app, noticeID("narrow-check"))).toBe(1);
    expect(app.accessibility(target("narrow-check"))).toMatchObject({ name: update, disabled: false });
    expect(app.shows(`${target("narrow-manual")} >> text:${unavailable}`)).toBe(true);
    expect(app.shows(`${target("narrow-command")} >> text:openchamber update`)).toBe(true);
  });

  test("shows an offered update and opens the link for the offered version", async () => {
    const app = await openNotice();
    await play(app, "available");
    expect(probeCount(app, noticeID("base-check"))).toBe(1);
    expect(app.accessibility("id:update-modal")).toMatchObject({ role: "dialog", name: dialogLabel });
    expect(app.accessibility("id:update-close")).toMatchObject({ role: "button", name: "Закрити" });
    expect(app.accessibility("id:update-now")).toMatchObject({ role: "button", name: installLabel, disabled: false });
    expect(app.accessibility("id:update-github")).toMatchObject({ role: "link", name: "GitHub" });
    expect(app.texts()).toContain("2.9.0");
    await app.press("id:update-github");
    expect(probeCount(app, noticeID("base-release:https://github.com/openchamber/openchamber/releases/tag/v2.9.0"))).toBe(1);
  });

  test("starts one install and disables the close button while it runs", async () => {
    const app = await openNotice();
    await play(app, "install");
    expect(probeCount(app, noticeID("base-install"))).toBe(1);
    expect(app.texts()).toContain("Встановлення оновлення...");
    expect(app.accessibility("id:update-close")?.disabled).toBe(true);
    expect(app.count("id:update-now")).toBe(0);
  });

  test("Tab takes focus without starting a check; the next Enter activates it", async () => {
    const app = await openNotice();
    await play(app, "keyboard-focus");
    expect(probeCount(app, noticeID("base-check"))).toBe(0);
    await app.keyboard.press("return");
    await app.waitFor("id:update-dialog");
    expect(probeCount(app, noticeID("base-check"))).toBe(1);
  });

  for (const name of ["dismiss-escape", "dismiss-close"]) {
    test(`${name} returns to the notice, which can check again`, async () => {
      const app = await openNotice();
      await play(app, name);
      await app.waitFor("id:update-dialog", { state: "gone" });
      expect(probeCount(app, noticeID("base-check"))).toBe(1);
      expect(app.accessibility(target("base-check"))).toMatchObject({ role: "button", name: update, disabled: false });
      await app.press(target("base-check"));
      await app.waitFor("id:update-dialog");
      expect(probeCount(app, noticeID("base-check"))).toBe(2);
    });
  }
});
