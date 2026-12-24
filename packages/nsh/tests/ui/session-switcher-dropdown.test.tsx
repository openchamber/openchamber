import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { LONG_TITLE, switcherStates } from "../../src/ui/session-switcher-dropdown.states";
import reactDark from "../../units/session-switcher-dropdown/react.dark.layout.json";
import reactLight from "../../units/session-switcher-dropdown/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox, matchesReactColor } from "../helpers/react-box";

type ReferenceNode = { testID: string; bounds: { height: number; width: number }; textBounds?: { width: number }; background: string | null; states: { hover: { background: string } } };
const reference = { light: reactLight, dark: reactDark };
const referenceNode = (scheme: keyof typeof reference, id: string) => {
  const nodes: ReferenceNode[] = reference[scheme].nodes;
  const node = nodes.find((entry) => entry.testID === `switcher-default-${id}`);
  if (!node) throw new Error(`React fixture is missing ${scheme} ${id}`);
  return node;
};
/** The trigger is as wide as its label, and the host gives every letter one width. */
const aroundLabel = (part: string, width: number, label?: number) => part === "trigger" ? width - (label ?? Number.NaN) : width;
const title = () => t("sessions.sidebar.header.actions.newSession");
const expand = () => t("sessions.sidebar.session.subsessions.expand");
const collapse = () => t("sessions.sidebar.session.subsessions.collapse");
const age = (count: number) => t("common.relative.hoursAgoCompact", { count });
const id = (part: string, state = "default") => `id:switcher-${state}-${part}`;
const fill = (app: App, part: string, state?: string) => app.viewStyle(id(part, state))?.backgroundColor ?? null;
const highlighted = (app: App, part: string, state?: string) => {
  const expected = referenceNode("light", "ses_other").states.hover.background;
  expect(expected).toBeTruthy();
  return app.waitUntil(() => matchesReactColor(fill(app, part, state), expected));
};
const closed = (app: App, state?: string) => app.waitFor(id("new-session", state), { state: "gone" });
const open = (state: string, width = 1280) => openUnit("session-switcher-dropdown", { width }, { state: `switcher-${state}` });

describe("SessionSwitcherDropdown", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`required rows match React's heights and fills (${scheme})`, async () => {
      const app = await openUnit("session-switcher-dropdown", { colorScheme: scheme });
      await app.waitFor(id("ses_parent"));
      for (const part of ["trigger", "outside", "content", "new-session", "ses_parent", "ses_parent-expand", "ses_other"]) {
        const expected = referenceNode(scheme, part);
        const actual = app.layout(id(part));
        if (!actual) throw new Error(`NSH fixture is missing ${part}`);
        expect({ part, width: Math.abs(aroundLabel(part, actual.width, app.layout(`${id(part)} >> text:${title()}`)?.width) - aroundLabel(part, expected.bounds.width, expected.textBounds?.width)) <= 1 })
          .toEqual({ part, width: true });
        expectReactBox({ id: part, height: actual.height, fill: fill(app, part) }, {
          id: part, height: expected.bounds.height, fill: expected.background,
        });
      }
      expect(app.count(id("ses_child"))).toBe(0);
      await app.hover(id("ses_other"));
      expectReactBox({ id: "ses_other", hover: fill(app, "ses_other") }, {
        id: "ses_other", hover: referenceNode(scheme, "ses_other").states.hover.background,
      });
    });
  }

  for (const state of switcherStates) {
    test(`${state.id} mounts the expected trigger and content`, async () => {
      const app = await openUnit("session-switcher-dropdown", { width: state.width ?? 1280 }, { state: state.id });
      await app.waitFor(`id:${state.id}-trigger`);
      expect(app.count(`id:${state.id}-new-session`)).toBe(state.open === false ? 0 : 1);
      expect(app.count(`id:${state.id}-empty`)).toBe(state.empty ? 1 : 0);
    });
  }

  test("exposes the menu button, the named rows and the pointer-only fold control", async () => {
    const app = await open("default");
    expect(app.accessibility(id("trigger"))).toMatchObject({ role: "button", name: title(), disabled: false, expanded: true });
    expect(app.accessibility("role:menu")?.role).toBe("menu");
    expect(app.accessibility(id("new-session"))).toMatchObject({ role: "menuitem", name: title(), disabled: false });
    expect(app.accessibility(id("ses_other"))).toMatchObject({ role: "menuitem", name: `${LONG_TITLE} ${age(5)} Other project`, disabled: false });
    expect(app.accessibility(id("ses_parent-expand"))).toMatchObject({ role: "button", name: expand(), disabled: false });
    expect(app.texts()).toContain("Sidebar badge rework");
    expect(app.texts()).toContain("Atlas");
    expect(app.texts()).toContain("feature/switcher");
    expect(app.texts()).not.toContain("HEAD");
    await app.press(id("ses_parent-expand"));
    await app.waitFor(id("ses_child"));
    expect(app.accessibility(id("ses_parent-expand"))?.name).toBe(collapse());
    expect(probeCount(app, "open:false")).toBe(0);
    expect(probeCount(app, "session:ses_parent:/work/app")).toBe(0);
    await app.press(id("ses_parent-expand"));
    await app.waitFor(id("ses_child"), { state: "gone" });
    expect(app.accessibility(id("ses_parent-expand"))?.name).toBe(expand());
  });

  test("compact places the fold before the title and omits project and branch labels", async () => {
    const app = await open("compact");
    const parent = app.accessibility(id("ses_parent", "compact"));
    expect(parent?.name).toBe(`${expand()} Sidebar badge rework ${age(2)}`);
    expect(app.texts()).not.toContain("Atlas");
    expect(app.texts()).not.toContain("feature/switcher");
    expect(probeCount(app, "refresh:recent")).toBe(1);
    expect(probeCount(app, "refresh:global")).toBe(0);
    await app.press(id("ses_parent-expand", "compact"));
    await app.waitFor(id("ses_child", "compact"));
  });

  test("a closed or disabled trigger doesn't refresh; an enabled press refreshes once and outside press closes", async () => {
    const disabled = await open("disabled");
    expect(disabled.accessibility(id("trigger", "disabled"))).toMatchObject({ role: "button", name: title(), disabled: true });
    await expect(disabled.press(id("trigger", "disabled"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    await disabled.keyboard.press("tab");
    await disabled.keyboard.press("enter");
    expect(disabled.count(id("new-session", "disabled"))).toBe(0);
    expect(probeCount(disabled, "refresh:global")).toBe(0);
    const app = await open("closed");
    expect(probeCount(app, "refresh:global")).toBe(0);
    await app.press(id("trigger", "closed"));
    await app.waitFor(id("new-session", "closed"));
    expect(probeCount(app, "open:true")).toBe(1);
    expect(probeCount(app, "refresh:global")).toBe(1);
    await app.press(id("outside", "closed"));
    await closed(app, "closed");
    expect(probeCount(app, "open:false")).toBe(1);
  });

  test("keyboard opens, moves through rows, skips fold buttons and returns to the trigger after Escape", async () => {
    const app = await open("closed");
    await app.keyboard.press("tab");
    await app.keyboard.press("down");
    await app.waitFor(id("new-session", "closed"));
    await highlighted(app, "new-session", "closed");
    await app.keyboard.press("down");
    await highlighted(app, "ses_parent", "closed");
    await app.keyboard.press("ctrl+n");
    await highlighted(app, "ses_other", "closed");
    await app.keyboard.press("ctrl+p");
    await highlighted(app, "ses_parent", "closed");
    await app.keyboard.press("up");
    await highlighted(app, "new-session", "closed");
    await app.keyboard.press("escape");
    await closed(app, "closed");
    await app.keyboard.press("enter");
    await app.waitFor(id("new-session", "closed"));
    expect(probeCount(app, "open:true")).toBe(2);
  });

  test("Enter selects the focused row and provides its session ID and resolved directory exactly once", async () => {
    const app = await open("closed");
    await app.keyboard.press("tab");
    await app.keyboard.press("down");
    await app.waitFor(id("new-session", "closed"));
    await app.keyboard.press("end");
    await highlighted(app, "ses_other", "closed");
    await app.keyboard.press("enter");
    await closed(app, "closed");
    expect(probeCount(app, "session:ses_other:/work/other")).toBe(1);
    expect(probeCount(app, "open:false")).toBe(1);
  });

  test("choosing the already active row only closes; an empty menu can start a draft", async () => {
    const active = await open("active");
    expect(active.count(id("ses_other-activity", "active"))).toBe(0);
    await active.press(id("ses_other", "active"));
    await closed(active, "active");
    expect(probeCount(active, "session:ses_other:/work/other")).toBe(0);
    expect(probeCount(active, "open:false")).toBe(1);
    const empty = await open("empty");
    expect(empty.texts()).toContain(t("sessions.switcher.empty"));
    await empty.press(id("new-session", "empty"));
    await closed(empty, "empty");
    expect(probeCount(empty, "draft:false")).toBe(1);
    expect(probeCount(empty, "open:false")).toBe(1);
  });

  test("a missing age result uses the localized age of React's undated-session fallback", async () => {
    const app = await open("undated");
    expect(app.texts()).toContain(t("common.relative.minutesAgoCompact", { count: 1 }));
  });

  test("the current descendant expands both ancestors and receives focus, while a draft takes precedence", async () => {
    const app = await open("descendant");
    await app.waitFor(id("ses_leaf", "descendant"));
    expect(app.accessibility(id("ses_parent-expand", "descendant"))?.name).toBe(collapse());
    expect(app.accessibility(id("ses_child-expand", "descendant"))?.name).toBe(collapse());
    await app.keyboard.press("ctrl+p");
    await highlighted(app, "ses_child", "descendant");
    const draft = await open("draft");
    await highlighted(draft, "new-session", "draft");
    expect(draft.count(id("ses_child", "draft"))).toBe(0);
    await draft.keyboard.press("space");
    await closed(draft, "draft");
    expect(probeCount(draft, "draft:false")).toBe(1);
    const missing = await open("missing");
    expect(missing.count(id("ses_child", "missing"))).toBe(0);
    expect(fill(missing, "ses_other", "missing")).toBeNull();
  });

  test("draws the scoped results and includes the current root in the last recent slot", async () => {
    const scoped = await open("scoped");
    expect(scoped.texts()).toContain("Atlas");
    expect(scoped.count(id("ses_other", "scoped"))).toBe(0);
    const limited = await open("limit");
    await limited.waitFor(id("ses_leaf", "limit"));
    const recent = Array.from({ length: 9 }, (_, index) => id(`ses_recent_${index}`, "limit"));
    expect(recent.map((row) => limited.count(row))).toEqual(Array<number>(9).fill(1));
    expect(limited.count(id("ses_recent_9", "limit"))).toBe(0);
    expect(limited.count(id("ses_archived", "limit"))).toBe(0);
    expect(limited.count(id("ses_parent", "limit"))).toBe(1);
  });

  test("renders the managed chat without the registered enclosing project's label", async () => {
    const app = await open("projectless");
    expect(app.accessibility(id("ses_chat", "projectless"))?.name).toBe(`Managed conversation ${age(1)}`);
    expect(app.accessibility(id("ses_parent", "projectless"))?.name).toBe(`Sidebar badge rework ${age(2)} Atlas feature/switcher`);
  });

  test("shows turn activity in preference to unread, and keeps an explicit unread mark on the selected row", async () => {
    const app = await open("activity");
    expect(app.texts()).toContain(t("sessions.sidebar.session.untitled"));
    const indicators = {
      running: "active", workflow: "workflowRunning", subagent: "backgroundSubagent",
      shell: "backgroundCommand", image: "backgroundImage", pull: "waitingOnPullRequest",
      extension: "waitingOnExtension", unread: "unread",
    } as const;
    for (const [part, key] of Object.entries(indicators)) {
      expect(app.count(id(`ses_${part}-activity`, "activity"))).toBe(1);
      expect(app.count(`label:${t(`sessions.sidebar.session.status.${key}`)}`)).toBe(1);
    }
    const marked = await open("marked");
    expect(marked.count(id("ses_other-activity", "marked"))).toBe(1);
  });

  test("caps the width at a narrow viewport and exposes translated labels in RTL", async () => {
    const narrow = await open("narrow", 300);
    const width = narrow.layout(id("content", "narrow"))?.width;
    expect(width).toBeGreaterThan(250);
    expect(width).toBeLessThanOrEqual(268);
    const rtl = await open("rtl");
    await rtl.waitFor(id("ses_parent", "rtl"));
    expect(rtl.accessibility(id("trigger", "rtl"))?.name).toBe("جلسة جديدة");
    expect(rtl.accessibility(id("ses_parent-expand", "rtl"))?.name).toBe("توسيع الجلسات الفرعية");
    expect(rtl.texts()).toContain("2 س");
  });
});
