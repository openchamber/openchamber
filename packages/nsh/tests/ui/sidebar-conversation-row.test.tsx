import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { sidebarConversationRowStates } from "../../src/ui/sidebar-conversation-row.states";
import interactions from "../../units/sidebar-conversation-row/interactions.json";
import reactDark from "../../units/sidebar-conversation-row/react.dark.layout.json";
import reactLight from "../../units/sidebar-conversation-row/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...sidebarConversationRowStates];
const id = (name: string) => `sidebar-conversation-row-${name}`;
const row = id("match");
const picker = `id:${row}-result-more-matches`;
const matches = `id:${row}-matches`;
const pager = `${matches}-more`;

// Opening the match list pushes the controls below the fixture's first height, and headless presses need them on screen.
const openTall = () => openUnit("sidebar-conversation-row", { height: 1200 });

async function play(app: App, suffix: string) {
  const scene = interactions.find((entry) => entry.id === id(suffix));
  if (!scene) throw new Error(`Missing interaction: ${suffix}`);
  for (const step of scene.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("SidebarConversationRow", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("sidebar-conversation-row", { colorScheme: scheme });
      for (const { id: stateID } of states) {
        const frame = `${stateID}-frame`;
        if (!react.nodes.some((node: { testID: string | null }) => node.testID === frame)) throw new Error(`Missing React frame for ${stateID}`);
        expect(app.count(`id:${frame}`)).toBe(1);
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === stateID);
        if (!expected) throw new Error(`Missing React layout for ${stateID}`);
        expect(app.count(`id:${stateID}`)).toBe(1);
        expectReactBox({ id: stateID, height: app.layout(`id:${stateID}`)?.height, fill: app.viewStyle(`id:${stateID}`)?.backgroundColor ?? null }, {
          id: stateID, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("sidebar-conversation-row");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the search footer buttons say what they do and call back once", async () => {
    const app = await openUnit("sidebar-conversation-row");
    const more = app.accessibility(`id:${id("load-more")}`);
    expect({ role: more?.role, name: more?.name }).toEqual({ role: "button", name: "Show more" });
    await play(app, "load-more-pressed");
    expect(probeCount(app, `more:${id("load-more")}`)).toBe(1);
    await play(app, "show-archived-pressed");
    expect(probeCount(app, `show:${id("show-archived")}:archived`)).toBe(1);
    expect(app.texts()).toContain("Archived");
  });

  test("a mobile load-more button is a full touch target", async () => {
    const app = await openUnit("sidebar-conversation-row");
    expect(app.layout(`id:${id("load-more-mobile")}`)?.height).toBeGreaterThanOrEqual(44);
    expect(app.layout(`id:${id("show-archived-mobile")}`)?.height).toBeGreaterThanOrEqual(44);
  });

  test("the title and matched excerpt open the intended session and message without requesting extra hits", async () => {
    const app = await openUnit("sidebar-conversation-row");
    await play(app, "title-open");
    await play(app, "excerpt-open");
    expect(probeCount(app, "open:ses_match:none")).toBe(1);
    expect(probeCount(app, "open:ses_match:msg_1")).toBe(1);
    expect(probeCount(app, `opened:${row}`)).toBe(2);
    expect(probeCount(app, "matches:ses_match:composer:user:all:20")).toBe(0);
    expect(app.count(`id:${row}-result-meta`)).toBe(0);
    expect(app.count(`id:${row}-result-age`)).toBe(1);
    expect(app.count(`id:${id("chat")}-result-age`)).toBe(0);
    expect(app.count("role:image[Project A]")).toBe(1);
    expect(app.count("role:image[openchamber]")).toBeGreaterThan(0);
    expect(app.count("role:image[Chats]")).toBeGreaterThan(0);
    expect(app.accessibility(`id:${row}-result-excerpt-action`)?.name).toContain("You:");
  });

  test("a mobile match still shows the project and opens at the exact message", async () => {
    const app = await openUnit("sidebar-conversation-row");
    const phone = id("match-mobile");
    expect(app.count("role:image[Mobile Project]")).toBe(1);
    expect(app.count(`id:${phone}-result-age`)).toBe(1);
    expect(app.accessibility(`id:${phone}-result-excerpt-action`)?.name).toContain("You:");
    await play(app, "excerpt-open-mobile");
    expect(probeCount(app, "open:ses_match_mobile:msg_1")).toBe(1);
  });

  test("selection is hidden while a page covers the current conversation", async () => {
    const app = await openUnit("sidebar-conversation-row");
    const selector = `id:${id("selected")}-result`;
    const selected = reactLight.nodes.find((node: { testID: string | null }) => node.testID === `${id("selected")}-result`)?.background;
    if (!selected) throw new Error("Missing React's selected conversation fill");
    const expectSelected = () =>
      expectReactBox({ id: selector, fill: app.viewStyle(selector)?.backgroundColor ?? null }, { id: selector, fill: selected });
    expectSelected();
    await app.press(`id:${id("control-cover")}`);
    expect(app.viewStyle(selector)?.backgroundColor ?? null).toBeNull();
    await app.press(`id:${id("control-cover")}`);
    expectSelected();
  });

  test("expanded results are scoped by session and author, omit the excerpt, and page to an older message", async () => {
    const app = await openTall();
    await play(app, "matches-expanded");
    expect(probeCount(app, "matches:ses_match:composer:user:all:20")).toBeGreaterThan(0);
    expect(app.count(`${matches}-hit-msg_1`)).toBe(0);
    expect(app.count(`${matches}-hit-msg_agent`)).toBe(0);
    await app.press(`${matches}-hit-msg_2`);
    expect(probeCount(app, "open:ses_match:msg_2")).toBe(1);
    await app.press(pager);
    await app.waitFor(`${matches}-hit-msg_3`);
    expect(probeCount(app, `page:${row}:2:msg_3`)).toBe(1);
    await app.press(`${matches}-hit-msg_3`);
    expect(probeCount(app, "open:ses_match:msg_3")).toBe(1);
    expect(app.count(pager)).toBe(0);
  });

  test("changing author, policy, or runtime closes the old actionable matches without reopening them", async () => {
    const app = await openTall();
    for (const control of ["author", "enabled", "scope", "runtime"]) {
      await play(app, "matches-expanded");
      const scope = probeCount(app, "matches:ses_match:composer:user:all:20");
      await app.press(`id:${id(`control-${control}`)}`);
      expect(app.count(matches)).toBe(0);
      if (control === "enabled" || control === "scope") {
        expect(app.count(picker)).toBe(0);
        expect(app.count(`id:${row}-result-excerpt-action`)).toBe(0);
      }
      await app.press(`id:${id(`control-${control}`)}`);
      expect(app.count(matches)).toBe(0);
      expect(probeCount(app, "matches:ses_match:composer:user:all:20")).toBe(scope);
    }
    await app.press(`id:${id("control-assistant")}`);
    expect(app.count(`id:${row}-result-excerpt-action`)).toBe(0);
  });

  for (const [status, label] of [
    ["pending", "search.omni.status.searching"], ["error", "search.omni.status.error"],
    ["unavailable", "search.omni.status.unsupported"], ["too-short", "search.omni.status.tooShort"],
  ] as const) {
    test(`${status} reports its message-search state`, async () => {
      const app = await openUnit("sidebar-conversation-row");
      await play(app, `matches-${status}`);
      expect(app.count(`id:${id(status)}-matches-status`)).toBe(1);
      expect(app.texts()).toContain(t(label));
    });
  }

  test("a failed page keeps old hits, offers retry, then clears the error", async () => {
    const app = await openTall();
    await play(app, "matches-page-failed");
    expect(app.count(`${matches}-hit-msg_2`)).toBe(1);
    expect(app.enabled(pager)).toBe(true);
    await app.press(pager);
    await app.waitFor(`${matches}-hit-msg_3`);
    expect(app.count(`${matches}-status`)).toBe(0);
    expect(probeCount(app, `page:${row}:2:msg_3`)).toBe(2);
  });

  test("loading another page disables the pager without hiding earlier hits", async () => {
    const app = await openTall();
    await play(app, "matches-page-pending");
    expect(app.enabled(pager)).toBe(false);
    expect(app.count(`${matches}-hit-msg_2`)).toBe(1);
    await app.press(`id:${id("control-resume-page")}`);
    await app.waitFor(`${matches}-hit-msg_3`);
    expect(app.count(pager)).toBe(0);
  });

  test("VS Code suppresses the excerpt and extra matches", async () => {
    const app = await openUnit("sidebar-conversation-row", {}, { surface: "vscode" });
    expect(app.count(`id:${row}-result-title-action`)).toBe(1);
    expect(app.count(`id:${row}-result-excerpt-action`)).toBe(0);
    expect(app.count(picker)).toBe(0);
  });
});
