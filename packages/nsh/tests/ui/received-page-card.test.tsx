import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { receivedPageCardStates } from "../../src/ui/received-page-card.states";
import reactDark from "../../units/received-page-card/react.dark.layout.json";
import reactLight from "../../units/received-page-card/react.light.layout.json";
import type { ReferenceNode } from "../helpers/reference-a";
import { openUnit, probeCount } from "../helpers/open-unit";

type CardNode = ReferenceNode & { text: string | null };

const waiting = "received-page-card-waiting";
const waitingOpen = `id:${waiting}-open`;
const opened = "id:received-page-card-opened-title";
const waitingCall = `open:${waiting}:Release checklist`;

async function openCardFixture(colorScheme: "light" | "dark" = "light") {
  const app = await openUnit("received-page-card", { colorScheme });
  await app.waitFor(waitingOpen);
  return app;
}

describe("ReceivedPageCard", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state has React's height, fill and text (${scheme})`, async () => {
      const app = await openCardFixture(scheme);
      const nodes: CardNode[] = react.nodes;
      const texts = app.texts();
      for (const { id, props } of receivedPageCardStates) {
        expect(nodes.find((node) => node.testID === `${id}-frame`)).toBeDefined();
        expect(nodes.find((node) => node.testID === `${id}-title`)?.text).toBeTruthy();
        expect(nodes.find((node) => node.testID === `${id}-status`)).toBeDefined();
        expect(nodes.some((node) => node.testID === id)).toBe(!props.contentsOnly);
        expect(app.count(`id:${id}`)).toBe(props.contentsOnly ? 0 : 1);
      }
      for (const node of nodes) {
        const selector = `id:${node.testID}`;
        const actual = app.layout(selector);
        expect({ id: node.testID, count: app.count(selector) }).toEqual({ id: node.testID, count: 1 });
        expectReactBox({ id: node?.testID, height: actual?.height }, { id: node?.testID, height: node.bounds.height });
        expectReactBox({ id: selector, fill: app.viewStyle(selector)?.backgroundColor ?? null }, { id: selector, fill: node.background });
        if (node.text) expect(texts).toContain(node.text);
      }
    });

    test(`hover and keyboard-visible focus take React's hover fill (${scheme})`, async () => {
      const nodes: CardNode[] = react.nodes;
      const hoverFill = nodes.find((node) => node.testID === `${waiting}-open`)?.states?.hover?.background;
      expect(hoverFill).toBeTruthy();

      const pointer = await openCardFixture(scheme);
      await pointer.hover(waitingOpen);
      expectReactBox({ id: waitingOpen, hover: pointer.viewStyle(waitingOpen)?.backgroundColor ?? null }, { id: waitingOpen, hover: hoverFill });
      expect(probeCount(pointer, waitingCall)).toBe(0);

      const keyboard = await openCardFixture(scheme);
      await keyboard.keyboard.press("tab");
      expectReactBox({ id: waitingOpen, hover: keyboard.viewStyle(waitingOpen)?.backgroundColor ?? null }, { id: waitingOpen, hover: hoverFill });
      expect(probeCount(keyboard, waitingCall)).toBe(0);
    });
  }

  test("opens each available page once with its id and displayed title", async () => {
    const app = await openCardFixture();
    for (const { id, props } of receivedPageCardStates) {
      const open = `id:${id}-open`;
      if (!props.payload.receivedId || props.isVSCodeRuntime || props.receivedPage?.missing || props.receivedPage?.turnedOff) {
        expect(app.count(open)).toBe(0);
        continue;
      }
      expect(app.accessibility(open)).toMatchObject({ role: "button", name: "Ouvrir", disabled: false });
      const title = props.receivedPage?.page?.title || props.payload.title;
      await app.press(open);
      await app.waitFor(opened);
      expect(probeCount(app, `open:${props.payload.receivedId}:${title}`)).toBe(1);
    }
  });

  for (const key of ["return", "space"]) {
    test(`Tab then ${key} opens the focused page once`, async () => {
      const app = await openCardFixture();
      await app.keyboard.press("tab");
      await app.keyboard.press(key);
      await app.waitFor(opened);
      expect(probeCount(app, waitingCall)).toBe(1);
      expect(app.texts()).toContain("Release checklist");
    });
  }

  test("unavailable pages have no focusable or pressable Open control", async () => {
    const app = await openCardFixture();
    for (const state of ["no-id", "host-title", "gone", "turned-off", "vscode"]) {
      const id = `received-page-card-${state}`;
      expect(app.accessibility(`id:${id}-open`)).toBeNull();
    }
    expect(app.count(opened)).toBe(0);
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    expect(probeCount(app, "open:received-page-card-pending:Shared report")).toBe(1);
  });

  test("a shared page without a received id keeps the sent title in its card", async () => {
    const app = await openCardFixture();
    expect(app.count("id:received-page-card-no-id")).toBe(1);
    expect(app.count("id:received-page-card-no-id >> text:Shared report")).toBe(1);
    expect(app.count("id:received-page-card-no-id >> text:Non ouverte")).toBe(1);
  });

  test("a narrow card keeps the full title and renders only the first four outline rows", async () => {
    const app = await openCardFixture();
    const narrow = "received-page-card-narrow";
    const hint = `id:${narrow}-title-hint`;
    expect(app.count(hint)).toBe(0);
    await app.hover(`id:${narrow}-title`);
    await app.waitFor(hint);
    const title = receivedPageCardStates.find(({ id }) => id === narrow)?.props.receivedPage?.page?.title;
    expect(title).toBeTruthy();
    expect(app.accessibility(hint)?.name).toBe(title);
    for (const index of [1, 2, 3, 4]) expect(app.count(`id:${narrow}-outline-${index}`)).toBe(1);
    expect(app.count(`id:${narrow}-outline-5`)).toBe(0);
    expect(app.texts()).not.toContain("Archiver le dossier");
    expect(app.count(opened)).toBe(0);
  });
});
