import { describe, expect, test } from "bun:test";
import { GuestPopoverController, getGuestPopoverController, positionGuestPopover } from "@/lib/guests/popovers";
const frame = { left: 100, top: 50, width: 600, height: 400, clientWidth: 600, clientHeight: 400 };
const viewport = { width: 1200, height: 800 };
const anchor = { x: 200, y: 150, width: 40, height: 20 };
const req = (over) => ({
  anchor,
  width: 240,
  height: 160,
  frame,
  viewport,
  ...over
});

describe("positionGuestPopover", () => {
  test("default side is left", () => {
    expect(positionGuestPopover(req({})));
  });
  test("each side with room", () => {
    for (const side of ["left", "right", "top", "bottom"]) {
      expect([side, positionGuestPopover(req({ side }))]);
    }
  });
  test("left without room flips right", () => {
    expect(positionGuestPopover(req({ side: "left", anchor: { x: 0, y: 150, width: 40, height: 20 } })));
  });
  test("top without room flips bottom", () => {
    expect(positionGuestPopover(req({ side: "top", anchor: { x: 200, y: 0, width: 40, height: 20 } })));
  });
  test("right without room flips left", () => {
    expect(positionGuestPopover(req({ side: "right", frame: { ...frame, left: 500 }, anchor: { x: 560, y: 150, width: 40, height: 20 } })));
  });
  test("bottom without room flips top", () => {
    expect(positionGuestPopover(req({ side: "bottom", anchor: { x: 200, y: 380, width: 40, height: 20 }, frame: { ...frame, top: 380 } })));
  });
  test("no room either way keeps side and clamps", () => {
    expect(positionGuestPopover(req({ side: "left", width: 1150, viewport: { width: 1200, height: 800 } })));
    expect(positionGuestPopover(req({ side: "top", height: 790 })));
  });
  test("popover larger than viewport is shrunk", () => {
    expect(positionGuestPopover(req({ width: 5000, height: 5000 })));
  });
  test("scaled frame", () => {
    expect(positionGuestPopover(req({ frame: { ...frame, width: 300, height: 200 }, side: "bottom" })));
  });
  test("zero client size", () => {
    expect(positionGuestPopover(req({ frame: { ...frame, clientWidth: 0 } })));
    expect(positionGuestPopover(req({ frame: { ...frame, clientHeight: 0 } })));
  });
  test("tiny viewport", () => {
    expect(positionGuestPopover(req({ viewport: { width: 16, height: 800 } })));
    expect(positionGuestPopover(req({ viewport: { width: 800, height: 16 } })));
    expect(positionGuestPopover(req({ viewport: { width: 17, height: 17 } })));
  });
  test("anchor outside the frame", () => {
    expect(positionGuestPopover(req({ anchor: { x: 700, y: 150, width: 40, height: 20 } })));
    expect(positionGuestPopover(req({ anchor: { x: 200, y: -100, width: 40, height: 20 } })));
  });
  test("zero-size anchor", () => {
    expect(positionGuestPopover(req({ anchor: { x: 200, y: 150, width: 0, height: 0 } })));
  });
  test("anchor partly off screen", () => {
    expect(positionGuestPopover(req({ frame: { ...frame, left: -100 }, anchor: { x: 50, y: 150, width: 100, height: 20 }, side: "right" })));
  });
  test("fractional values", () => {
    expect(positionGuestPopover(req({ frame: { left: 10.5, top: 3.25, width: 333.3, height: 222.2, clientWidth: 300, clientHeight: 200 }, anchor: { x: 33.3, y: 11.1, width: 7.7, height: 5.5 }, width: 99.9, height: 66.6, side: "right" })));
  });
});

describe("GuestPopoverController", () => {
  const activation = (id, log, allowed = true) => ({
    id,
    authorize: () => {
      log.push(["authorize", id]);
      return allowed;
    },
    close: (reason) => log.push(["close", id, reason])
  });
  test("claim, current and release", () => {
    const log = [];
    const controller = new GuestPopoverController;
    expect(controller.current());
    const a = activation("a", log);
    expect(controller.claim(a) === a);
    expect(controller.current()?.id);
    controller.release(a);
    expect(controller.current());
    expect(log);
  });
  test("claim replaces the previous one", () => {
    const log = [];
    const controller = new GuestPopoverController;
    const a = activation("a", log);
    const b = activation("b", log);
    controller.claim(a);
    controller.claim(b);
    expect(controller.current()?.id);
    controller.release(a);
    expect(controller.current()?.id);
    expect(log);
  });
  test("authorize allowed", () => {
    const log = [];
    const controller = new GuestPopoverController;
    const a = activation("a", log, true);
    controller.claim(a);
    expect(controller.authorize(a));
    expect(controller.current()?.id);
    expect(log);
  });
  test("authorize refused retires with owner", () => {
    const log = [];
    const controller = new GuestPopoverController;
    const a = activation("a", log, false);
    controller.claim(a);
    expect(controller.authorize(a));
    expect(controller.current());
    expect(log);
  });
  test("authorize a stale activation", () => {
    const log = [];
    const controller = new GuestPopoverController;
    const a = activation("a", log, true);
    const b = activation("b", log, true);
    controller.claim(a);
    controller.claim(b);
    expect(controller.authorize(a));
    expect(log);
  });
  test("retire only the active one", () => {
    const log = [];
    const controller = new GuestPopoverController;
    const a = activation("a", log);
    const b = activation("b", log);
    controller.claim(a);
    controller.retire(b, "escape");
    expect(controller.current()?.id);
    controller.retire(a, "outside");
    expect(controller.current());
    controller.retire(a, "closed");
    expect(log);
  });
});

describe("getGuestPopoverController", () => {
  test("one controller per document", () => {
    const docA = {};
    const docB = {};
    const first = getGuestPopoverController(docA);
    expect(getGuestPopoverController(docA) === first);
    expect(getGuestPopoverController(docB) === first);
    expect(first instanceof GuestPopoverController);
  });
});
