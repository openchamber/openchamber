import { expect, test } from "bun:test";

import type { PageElement, PageEvent } from "../../src/web/page/dom";
import { createEarlyField } from "../../src/web/page/start/early-field";

const PRESS = ["pointerdown", "mousedown", "pointerup", "click"];

function open() {
  const listeners = new Map<string, Set<(event: PageEvent) => void>>();
  const frames: (() => void)[] = [];
  const timers: (() => void)[] = [];
  let time = 0;
  let top = 400;
  let focus = "draft";
  const texts = new Map([["draft", ""], ["chat", ""], ["editor", ""]]);
  const element = () => {
    const made: Partial<PageElement> = {
      isConnected: true, contains: (other) => other === made, closest: () => null, getRootNode: () => ({}),
      getBoundingClientRect: () => ({ left: 300, top, width: 700, height: 52 }),
    };
    // SAFETY: the guard reads only these of an element.
    return made as PageElement;
  };
  const draft = element();
  const chat = element();
  const link = element();
  let shown = draft;
  const early = createEarlyField({
    addEventListener: (type, listener) => { listeners.set(type, (listeners.get(type) ?? new Set()).add(listener)); },
    removeEventListener: (type, listener) => { listeners.get(type)?.delete(listener); },
  }, () => shown, { now: () => time, afterFrame: (run) => { frames.push(run); }, later: (run) => { timers.push(run); } });
  let leave = early.watch();
  const draw = () => { for (const run of frames.splice(0)) run(); };
  const send = (type: string, target: PageElement, at: { born: number; y?: number; button?: number; detail?: number }) => {
    let isStopped = false;
    const event: Partial<PageEvent> = { type, target, timeStamp: at.born, clientX: 402, clientY: at.y ?? 430, button: at.button ?? 0, detail: at.detail ?? 1, preventDefault() {}, stopImmediatePropagation() { isStopped = true; } };
    for (const listener of [...listeners.get(type) ?? []]) {
      // SAFETY: the guard reads only these of an event.
      listener(event as PageEvent);
    }
    return !isStopped;
  };
  const press = (target: PageElement, at: { born: number; y?: number; button?: number }) => {
    const reached = PRESS.filter((type) => send(type, target, at));
    if (reached.includes("mousedown")) focus = target === chat ? "chat" : "body";
    if (reached.includes("click") && target === link) focus = "editor";
    return reached;
  };
  draw();
  return {
    draft, chat, link, draw, press, send, texts,
    wait() { for (const run of timers.splice(0)) run(); },
    change() { leave?.(); leave = early.watch(); },
    at(ms: number) { time = ms; },
    move(to: number) { top = to; send("pointermove", draft, { born: time }); },
    leave() { leave?.(); },
    swap() { leave?.(); shown = chat; focus = "chat"; early.chatShown(() => { focus = "chat"; }); },
    type(text: string) { if (texts.has(focus)) texts.set(focus, texts.get(focus) + text); },
    listening: () => [...listeners.values()].reduce((sum, each) => sum + each.size, 0),
  };
}

test("a press made on the draft's field and handled after the chat took its place leaves the letters in the chat's field", () => {
  const page = open();
  page.at(700);
  page.leave();
  page.swap();
  expect(page.press(page.link, { born: 512 })).toEqual([]);
  page.type("send me now");
  expect([...page.texts.values()]).toEqual(["", "send me now", ""]);
});

test("a press made before the chat is drawn goes to the field however late it is handled, one made after to the link", () => {
  const page = open();
  page.at(1000);
  page.swap();
  page.draw();
  expect(page.press(page.link, { born: 999 })).toEqual([]);
  expect(page.press(page.link, { born: 1001 })).toEqual(PRESS);
  expect(page.listening()).toBe(0);
});

test("a press elsewhere, with another button, on the chat's own field or before the change is left alone", () => {
  const page = open();
  expect(page.press(page.draft, { born: 100 })).toEqual(PRESS);
  page.at(700);
  page.swap();
  expect(page.press(page.link, { born: 512, y: 300 })).toEqual(PRESS);
  expect(page.press(page.link, { born: 512, button: 2 })).toEqual(PRESS);
  expect(page.press(page.chat, { born: 512 })).toEqual(PRESS);
});

test("the place is the one the draft's field had last", () => {
  const page = open();
  page.move(600);
  page.swap();
  expect(page.press(page.link, { born: 10, y: 430 })).toEqual(PRESS);
  expect(page.press(page.link, { born: 10, y: 630 })).toEqual([]);
});

test("a draft that changed while it was open leaves one rule, and a press made after the chat is drawn reaches the link", () => {
  const page = open();
  page.change();
  page.change();
  page.at(1000);
  page.swap();
  expect(page.press(page.link, { born: 999 })).toEqual([]);
  page.type("send me now");
  expect(page.texts.get("chat")).toBe("send me now");
  page.draw();
  expect(page.press(page.link, { born: 1001 })).toEqual(PRESS);
  expect(page.listening()).toBe(0);
});

test("without a first chat no press is touched and nothing listens", () => {
  const page = open();
  page.change();
  expect(page.press(page.link, { born: 100 })).toEqual(PRESS);
  page.leave();
  expect(page.press(page.link, { born: 100 })).toEqual(PRESS);
  expect(page.listening()).toBe(0);
});

test("a redirected press that ends without a click takes no later click, and the keyboard's click is never taken", () => {
  const page = open();
  page.at(1000);
  page.swap();
  page.draw();
  expect(page.send("pointerdown", page.link, { born: 900 })).toBe(false);
  expect(page.send("click", page.link, { born: 1100, detail: 0 })).toBe(true);
  page.send("pointercancel", page.link, { born: 1200 });
  expect(page.send("click", page.link, { born: 1300 })).toBe(true);
});

test("the rule ends soon after the chat is drawn, but a press it took keeps its click", () => {
  const idle = open();
  idle.swap();
  idle.draw();
  idle.wait();
  expect(idle.listening()).toBe(0);
  const held = open();
  held.at(1000);
  held.swap();
  held.draw();
  held.send("pointerdown", held.link, { born: 900 });
  held.wait();
  expect(held.send("click", held.link, { born: 2500 })).toBe(false);
  expect(held.listening()).toBe(0);
});
