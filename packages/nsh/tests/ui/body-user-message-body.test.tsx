import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { userMessageBodyStates, userMessageExtraAction, userMessageOrigin, userMessageTexts } from "../../src/ui/body-user-message-body.states";
import reactDark from "../../units/body-user-message-body/react.dark.layout.json";
import reactLight from "../../units/body-user-message-body/react.light.layout.json";
import { openUnit, pressDisabled, probeCount } from "../helpers/open-unit";

const unit = "body-user-message-body";
const sid = (name: string) => `${unit}-${name}`;
const openState = (name: string) => {
  const state = userMessageBodyStates.find(({ id }) => id === sid(name));
  if (!state) throw new Error(`Unknown user message state ${name}`);
  return openUnit(unit, { width: state.width + 32 }, { state: state.id });
};
const openMenu = async (app: Awaited<ReturnType<typeof openState>>, name: string) => {
  await app.hover(`id:${sid(name)}-actions`);
  await app.press(`id:${sid(name)}-more`);
};

describe("UserMessageBody", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      let compared = 0;
      for (const { id } of userMessageBodyStates) {
        for (const target of [`${id}-frame`, id, `${id}-actions`, `${id}-footer`, `${id}-content`]) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === target);
          if (!expected) {
            expect({ target, shown: app.count(`id:${target}`) }).toEqual({ target, shown: 0 });
            continue;
          }
          compared++;
          expectReactBox({ id: expected?.testID, target, height: app.layout(`id:${target}`)?.height, fill: app.viewStyle(`id:${target}`)?.backgroundColor ?? null }, {
            id: expected?.testID, target, height: expected.bounds.height, fill: expected.background,
          });
        }
      }
      expect(compared).toBeGreaterThan(userMessageBodyStates.length);
    });
  }

  test("shows React's texts", async () => {
    // React's capture joins the text under a node, with the quote's label that only a screen reader hears.
    const spoken = `${t("chat.message.context.chatQuote")}: `;
    const plain = (text: string) => text.replace(/\s+/g, "");
    const nodes = reactLight.nodes.filter((node: { testID: string | null; text: string | null }) => node.testID && node.text);
    expect(nodes.length).toBeGreaterThan(userMessageBodyStates.length / 2);
    let matched = 0;
    for (const { id } of [...userMessageBodyStates].sort((a, b) => b.id.length - a.id.length)) {
      const own = nodes.filter(({ testID }) => testID === id || testID?.startsWith(`${id}-`))
        .filter(({ testID }) => !userMessageBodyStates.some((other) => other.id.length > id.length && (testID === other.id || testID?.startsWith(`${other.id}-`))));
      if (own.length === 0) continue;
      const app = await openState(id.slice(unit.length + 1));
      const pieces = app.texts().map(plain);
      const runs = new Set(pieces.flatMap((_, from) => pieces.slice(from).map((__, length) => pieces.slice(from, from + length + 1).join(""))));
      let labels = 0;
      for (const { testID, text } of own) {
        expect({ testID, text, shown: runs.has(plain((text ?? "").replaceAll(spoken, ""))) }).toEqual({ testID, text, shown: true });
        labels += (text ?? "").split(spoken).length - 1;
        matched++;
      }
      expect({ id, labels: app.count(`id:${id} >> label:${spoken.slice(0, -2)}`) }).toEqual({ id, labels });
    }
    expect(matched).toBe(nodes.length);
  });

  test("the bubble draws the text and never the actions; the actions part draws only the actions", async () => {
    const bubble = await openState("text");
    expect(bubble.texts()).toContain(userMessageTexts.short);
    expect(bubble.count(`id:${sid("text")}-actions`)).toBe(0);
    const actions = await openState("actions-full");
    expect(actions.count(`id:${sid("actions-full")}-actions`)).toBe(1);
    expect(actions.count(`id:${sid("actions-full")}`)).toBe(0);
    expect(actions.texts()).not.toContain(userMessageTexts.short);
  });

  test("desktop actions are hidden at rest and shown on hover", async () => {
    const app = await openState("actions-full");
    const buttons = `id:${sid("actions-full")}-action-buttons`;
    expect(app.viewStyle(buttons)?.opacity).toBe(0);
    await app.hover(`id:${sid("actions-full")}-actions`);
    await app.waitUntil(() => app.viewStyle(buttons)?.opacity === 1);
  });

  test("touch: on a coarse pointer the desktop actions show without hover and take a tap", async () => {
    const state = userMessageBodyStates.find(({ id }) => id === sid("actions-full"));
    if (!state) throw new Error("Unknown user message state actions-full");
    const app = await openUnit(unit, { platform: "ios", width: state.width + 32 }, { state: state.id });
    const id = sid("actions-full");
    expect(app.viewStyle(`id:${id}-action-buttons`)?.opacity).toBe(1);
    await app.press(`id:${id}-copy`);
    await app.waitUntil(() => probeCount(app, `${id}:copy`) === 1);
  });

  test("touch: a finger held on copy shows its hint until it lifts and copies nothing", async () => {
    const app = await openUnit(unit, { platform: "ios", width: 700, clock: {} }, { state: sid("actions-full") });
    const id = sid("actions-full");
    const hint = `text:${t("chat.messageBody.actions.copyMessage")}`;
    await app.dragAndHold(`id:${id}-copy`, { x: 0 }, { hold: 650 });
    expect(app.count(hint)).toBe(1);
    await app.drop();
    await app.clock?.runFor(300);
    expect(app.count(hint)).toBe(0);
    expect(probeCount(app, `${id}:copy`)).toBe(0);
  });

  test("keyboard: Tab reveals the hidden actions and Enter runs the focused one", async () => {
    const app = await openState("actions-full");
    const id = sid("actions-full");
    expect(app.viewStyle(`id:${id}-action-buttons`)?.opacity).toBe(0);
    await app.keyboard.press("tab");
    await app.waitUntil(() => app.viewStyle(`id:${id}-action-buttons`)?.opacity === 1);
    await app.keyboard.press("enter");
    await app.waitFor(`id:${id}-revert-conversation`);
  });

  test("revert and copy call their handlers once, with React's labels", async () => {
    const app = await openState("actions-full");
    const id = sid("actions-full");
    await app.hover(`id:${id}-actions`);
    expect(app.accessibility(`id:${id}-revert`)?.role).toBe("button");
    expect(app.accessibility(`id:${id}-revert`)?.name).toBe(t("chat.messageBody.actions.revertAria"));
    expect(app.accessibility(`id:${id}-copy`)?.name).toBe(t("chat.messageBody.actions.copyMessageAria"));
    expect(app.accessibility(`id:${id}-more`)?.name).toBe(t("chat.messageBody.actions.moreActions"));
    await app.press(`id:${id}-revert`);
    await app.press(`id:${id}-revert-files`);
    await app.waitUntil(() => probeCount(app, `${id}:revert`) === 1);
    await app.press(`id:${id}-copy`);
    await app.waitUntil(() => probeCount(app, `${id}:copy`) === 1);
    expect(probeCount(app, `${id}:revert`)).toBe(1);
    expect(probeCount(app, `${id}:fork`)).toBe(0);
  });

  test("the revert and more buttons are themselves what opens their menus, so the keyboard lands on a named button", async () => {
    const app = await openState("actions-full");
    const id = sid("actions-full");
    for (const [button, name] of [["revert", "revertAria"], ["more", "moreActions"]] as const) {
      await app.hover(`id:${id}-actions`);
      await app.press(`id:${id}-${button}`);
      await app.waitUntil(() => app.accessibility(`id:${id}-${button}`)?.expanded === true);
      expect(app.accessibility(`id:${id}-${button}`)?.name).toBe(t(`chat.messageBody.actions.${name}`));
      await app.keyboard.press("escape");
      await app.waitUntil(() => app.accessibility(`id:${id}-${button}`)?.expanded !== true);
    }
  });

  test("the timestamp sits before the buttons with its spoken label, and goes while pending", async () => {
    const app = await openState("actions-full");
    const label = app.accessibility(`id:${sid("actions-full")}-timestamp`)?.label ?? "";
    expect(label.startsWith(t("contextTooltips.chat.messageTime", { time: "" }).trim())).toBe(true);
    const pending = await openState("actions-pending");
    expect(pending.count(`id:${sid("actions-pending")}-timestamp`)).toBe(0);
    const none = await openState("actions-no-timestamp");
    expect(none.count(`id:${sid("actions-no-timestamp")}-timestamp`)).toBe(0);
  });

  test("a copied message shows the check icon in place of the copy icon", async () => {
    const app = await openState("actions-copied");
    expect(app.count(`id:${sid("actions-copied")}-copied-icon`)).toBe(1);
    expect(app.count(`id:${sid("actions-copied")}-copy-icon`)).toBe(0);
  });

  test("the menu lists snippet, selection, pin and fork, without copy and revert, and each item runs its action", async () => {
    const id = sid("actions-full");
    const app = await openState("actions-full");
    await openMenu(app, "actions-full");
    await app.waitFor(`id:${id}-menu-fork`);
    for (const item of ["save-as-snippet", "select-messages", "pin-context", "fork"]) expect(app.count(`id:${id}-menu-${item}`)).toBe(1);
    expect(app.count(`id:${id}-menu-copy`)).toBe(0);
    expect(app.count(`id:${id}-menu-revert-conversation`)).toBe(0);
    expect(app.count(`id:${id}-menu-revert-files`)).toBe(0);
    expect(app.accessibility(`id:${id}-menu-pin-context`)?.name).toContain(t("chat.messageBody.actions.pinContext"));
    await app.press(`id:${id}-menu-fork`);
    await app.waitUntil(() => probeCount(app, `${id}:fork`) === 1);
    await app.waitFor(`id:${id}-menu-fork`, { state: "gone" });
  });

  test("an open menu keeps the actions shown after the pointer leaves the row", async () => {
    const id = sid("actions-full");
    const app = await openState("actions-full");
    await openMenu(app, "actions-full");
    await app.waitFor(`id:${id}-menu-fork`);
    await app.hover(`id:${id}-menu-fork`);
    expect(app.viewStyle(`id:${id}-action-buttons`)?.opacity).toBe(1);
  });

  test("Escape closes the menu without running an action", async () => {
    const id = sid("actions-full");
    const app = await openState("actions-full");
    await openMenu(app, "actions-full");
    await app.waitFor(`id:${id}-menu-fork`);
    await app.keyboard.press("escape");
    await app.waitUntil(() => app.count(`id:${id}-menu-fork`) === 0);
    expect(probeCount(app, `${id}:fork`)).toBe(0);
  });

  test("a pinned message offers unpin, and a pending pin is disabled and does nothing", async () => {
    const pinned = await openState("actions-pinned");
    await openMenu(pinned, "actions-pinned");
    await pinned.waitFor(`id:${sid("actions-pinned")}-menu-pin-context`);
    expect(pinned.accessibility(`id:${sid("actions-pinned")}-menu-pin-context`)?.name).toContain(t("chat.messageBody.actions.unpinContext"));
    await pinned.press(`id:${sid("actions-pinned")}-menu-pin-context`);
    await pinned.waitUntil(() => probeCount(pinned, `${sid("actions-pinned")}:pin`) === 1);

    const pending = await openState("actions-pin-pending");
    const item = `id:${sid("actions-pin-pending")}-menu-pin-context`;
    await openMenu(pending, "actions-pin-pending");
    await pending.waitFor(item);
    await pressDisabled(pending, item);
    expect(probeCount(pending, `${sid("actions-pin-pending")}:pin`)).toBe(0);
  });

  test("the mini chat drops fork from the menu, and an extra action joins it", async () => {
    const mini = await openState("actions-mini-chat");
    await openMenu(mini, "actions-mini-chat");
    await mini.waitFor(`id:${sid("actions-mini-chat")}-menu-pin-context`);
    expect(mini.count(`id:${sid("actions-mini-chat")}-menu-fork`)).toBe(0);

    const extra = await openState("actions-extra");
    const item = `id:${sid("actions-extra")}-menu-${userMessageExtraAction.id}`;
    await openMenu(extra, "actions-extra");
    await extra.waitFor(item);
    expect(extra.accessibility(item)?.name).toContain(userMessageExtraAction.label);
    await extra.press(item);
    await extra.waitUntil(() => probeCount(extra, `${sid("actions-extra")}:extra`) === 1);
  });

  test("no handlers, the peek surface or no text leave only what React leaves", async () => {
    expect((await openState("actions-none")).count(`id:${sid("actions-none")}-actions`)).toBe(0);
    expect((await openState("actions-peek")).count(`id:${sid("actions-peek")}-actions`)).toBe(0);
    const noText = await openState("actions-no-text");
    const id = sid("actions-no-text");
    expect(noText.count(`id:${id}-copy`)).toBe(0);
    expect(noText.count(`id:${id}-revert`)).toBe(1);
    await openMenu(noText, "actions-no-text");
    await noText.waitFor(`id:${id}-menu-fork`);
    expect(noText.count(`id:${id}-menu-save-as-snippet`)).toBe(0);
    expect(noText.count(`id:${id}-menu-pin-context`)).toBe(0);
    const copyOnly = await openState("actions-copy-only");
    expect(copyOnly.count(`id:${sid("actions-copy-only")}-copy`)).toBe(1);
    expect(copyOnly.count(`id:${sid("actions-copy-only")}-more`)).toBe(0);
  });

  test("on a phone one visible button opens the action sheet; a row closes it and runs its action", async () => {
    const id = sid("actions-mobile");
    const app = await openState("actions-mobile");
    expect(app.viewStyle(`id:${id}-action-buttons`)?.opacity).toBe(1);
    expect(app.count(`id:${id}-timestamp`)).toBe(0);
    expect(app.accessibility(`id:${id}-more`)?.name).toBe(t("chat.messageBody.actions.moreActions"));
    await app.press(`id:${id}-more`);
    await app.waitFor(`id:${id}-sheet-copy`);
    expect(app.count(`id:${id}-sheet-timestamp`)).toBe(1);
    for (const item of ["copy", "save-as-snippet", "select-messages", "pin-context", "fork", "revert-conversation", "revert-files"]) expect(app.count(`id:${id}-sheet-${item}`)).toBe(1);
    await app.press(`id:${id}-sheet-revert-conversation`);
    await app.waitUntil(() => probeCount(app, `${id}:revert`) === 1);
    await app.waitUntil(() => app.count(`id:${id}-sheet-copy`) === 0);
  });

  test("the sheet's copy row copies and confirms with a toast", async () => {
    const id = sid("actions-mobile");
    const app = await openState("actions-mobile");
    await app.press(`id:${id}-more`);
    await app.waitFor(`id:${id}-sheet-copy`);
    await app.press(`id:${id}-sheet-copy`);
    await app.waitUntil(() => probeCount(app, `${id}:copy`) === 1);
    await app.waitUntil(() => app.texts().includes(t("chat.messageBody.toast.copied")));
  });

  test("a pending message's sheet has no timestamp row", async () => {
    const id = sid("actions-mobile-pending");
    const app = await openState("actions-mobile-pending");
    await app.press(`id:${id}-more`);
    await app.waitFor(`id:${id}-sheet-copy`);
    expect(app.count(`id:${id}-sheet-timestamp`)).toBe(0);
  });

  test("a long message expands and collapses through its toggle, which reports its state", async () => {
    const id = sid("long-collapsed");
    const app = await openState("long-collapsed");
    const toggle = `id:${id}-toggle`;
    await app.waitFor(toggle);
    expect(app.accessibility(toggle)?.role).toBe("button");
    expect(app.accessibility(toggle)?.expanded).toBe(false);
    expect(app.accessibility(toggle)?.name).toBe(t("chat.message.userText.showMore"));
    await app.press(toggle);
    expect(app.accessibility(toggle)?.expanded).toBe(true);
    expect(app.accessibility(toggle)?.name).toBe(t("chat.message.userText.showLess"));
    expect(probeCount(app, `${id}:row-expand`)).toBe(1);
    await app.press(toggle);
    expect(app.accessibility(toggle)?.expanded).toBe(false);
    expect(probeCount(app, `${id}:row-expand`)).toBe(1);
  });

  test("context parts past the collapse are hidden and counted until the message expands", async () => {
    const id = sid("hidden-context");
    const app = await openState("hidden-context");
    const toggle = `id:${id}-toggle`;
    await app.waitFor(toggle);
    expect(app.accessibility(toggle)?.name).toBe(t("chat.message.userText.showMoreHidden", { count: 1 }));
    expect(app.count(`id:${id}-text-2`)).toBe(0);
    await app.press(toggle);
    expect(app.count(`id:${id}-text-2`)).toBe(1);
    expect(app.accessibility(toggle)?.name).toBe(t("chat.message.userText.showLess"));
  });

  test("the lead-return note is not shown, and the prompt origin opens its session", async () => {
    const lead = await openState("lead-return");
    expect(lead.texts()).not.toContain("lead return");
    const origin = await openState("prompt-origin");
    const link = `id:${sid("prompt-origin")}-origin`;
    expect(origin.accessibility(link)?.name).toBe(userMessageOrigin.title);
    await origin.press(link);
    await origin.waitUntil(() => probeCount(origin, `${sid("prompt-origin")}:open-origin:${userMessageOrigin.sessionID}`) === 1);
    const untitled = await openState("prompt-origin-untitled");
    expect(untitled.accessibility(`id:${sid("prompt-origin-untitled")}-origin`)?.name).toBe(t("chat.message.userText.promptedByUnknown"));
  });

  test("an attachment shows its name, and a message of only files has no text", async () => {
    const app = await openState("attachment");
    expect(app.texts()).toContain("release-plan.txt");
    const only = await openState("attachment-only");
    expect(only.count(`id:${sid("attachment-only")}-text-0`)).toBe(0);
  });
});
