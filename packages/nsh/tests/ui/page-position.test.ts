import { expect, test } from "bun:test";

import { inset, originOf, overlap, place, type Placing } from "../../src/web/page/position";

const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height });
const size = (width: number, height: number) => ({ width, height });
const WINDOW = rect(0, 0, 400, 800);
const at = (placed: { left: number; top: number }) => [placed.left, placed.top];

test("a popup goes on the side asked for and lines up with its anchor", () => {
  const anchor = rect(100, 100, 80, 40);
  const below = place(anchor, size(120, 60), WINDOW, { placement: "bottom", align: "start", offset: 4 }, false);
  expect(below).toEqual({ left: 100, top: 144, placement: "bottom", align: "start", available: size(400, 656) });
  expect(at(place(anchor, size(120, 60), WINDOW, { placement: "top", offset: 4 }, false))).toEqual([80, 36]);
  expect(at(place(anchor, size(120, 60), WINDOW, { placement: "right", align: "end", offset: 4 }, false))).toEqual([184, 80]);
});

test("a popup without room goes on the other side, or on the one with more room", () => {
  const options: Placing = { placement: "bottom", align: "start", offset: 4 };
  const low = place(rect(100, 740, 80, 40), size(120, 60), WINDOW, options, false);
  expect([low.placement, ...at(low)]).toEqual(["top", 100, 676]);
  const tall = place(rect(0, 300, 50, 50), size(100, 600), WINDOW, options, false);
  expect([tall.placement, tall.top]).toEqual(["bottom", 200]);
  const cramped = place(rect(0, 300, 50, 50), size(100, 600), WINDOW, { ...options, placement: "top" }, false);
  expect(cramped.placement).toBe("bottom");
});

test("a popup stays inside its area, from its start when it is wider", () => {
  const anchor = rect(360, 100, 30, 30);
  expect(place(anchor, size(120, 60), WINDOW, { align: "start" }, false).left).toBe(280);
  expect(place(anchor, size(500, 60), WINDOW, {}, false).left).toBe(0);
});

test("a menu without room along its anchor lines up with the other edge, if less sticks out there", () => {
  const point = rect(380, 100, 0, 0);
  const options: Placing = { align: "start", alignOffset: 2, collisionAlign: "flip" };
  expect(place(point, size(120, 60), WINDOW, options, false).left).toBe(258);
  expect(place(point, size(390, 60), WINDOW, options, false).left).toBe(0);
  expect(place(rect(100, 100, 0, 0), size(120, 60), WINDOW, options, false).left).toBe(102);
  expect(place(rect(20, 100, 0, 0), size(120, 60), WINDOW, options, true).left).toBe(22);
  expect(place(rect(10, 100, 30, 30), size(120, 60), WINDOW, { ...options, align: "end", alignOffset: 0 }, false).left).toBe(10);
  const phone = rect(5, 5, 380, 800);
  expect(place(rect(132, 100, 28, 28), size(256, 60), phone, { align: "end", collisionAlign: "flip" }, false).left).toBe(129);
});

test("a submenu without room below lines up with the bottom of its row", () => {
  const row = rect(100, 700, 80, 30);
  const options: Placing = { placement: "right", align: "start", collisionAlign: "flip" };
  expect(at(place(row, size(120, 90), WINDOW, options, false))).toEqual([180, 700]);
  const turned = place(row, size(120, 200), WINDOW, options, false);
  expect([turned.align, ...at(turned)]).toEqual(["end", 180, 530]);
});

test("a popup grows from the corner at its anchor", () => {
  expect(originOf("bottom", "start", false)).toBe("left top");
  expect(originOf("bottom", "end", false)).toBe("right top");
  expect(originOf("top", "start", true)).toBe("right bottom");
  expect(originOf("right", "end", false)).toBe("left bottom");
});

test("alignOffset moves toward the end, from the end toward the start, and mirrors in RTL", () => {
  const area = rect(0, 0, 1000, 800);
  const anchor = rect(600, 700, 60, 24);
  const wide = size(424, 300);
  const end: Placing = { placement: "top", align: "end", offset: 4, alignOffset: -40 };
  expect(at(place(anchor, wide, area, end, false))).toEqual([276, 396]);
  expect(place(anchor, wide, area, end, true).left).toBe(560);
  expect(place(anchor, size(100, 50), area, { ...end, align: "start", alignOffset: 10 }, false).left).toBe(610);
  expect(place(anchor, size(100, 50), area, { ...end, placement: "left" }, true).top).toBe(714);
});

test("start and end follow the direction only above and below", () => {
  const anchor = rect(100, 100, 80, 40);
  expect(place(anchor, size(120, 60), WINDOW, { align: "start" }, true).left).toBe(60);
  expect(at(place(anchor, size(50, 60), WINDOW, { placement: "left", align: "start", offset: 4 }, true))).toEqual([46, 100]);
});

test("a context menu shifts over the pointer instead of flipping", () => {
  const area = rect(5, 5, 1430, 803);
  const options: Placing = { align: "start", offset: -5, alignOffset: 2, collisionSide: "shift" };
  const menu = size(226, 420);
  const shifted = place(rect(120, 488, 0, 0), menu, area, options, false);
  expect(shifted).toEqual({ left: 122, top: 388, placement: "bottom", align: "start", available: size(1430, 803) });
  expect(place(rect(120, 380, 0, 0), menu, area, options, false).top).toBe(375);
  const stays = place(rect(120, 488, 0, 0), menu, area, { ...options, collisionSide: "none" }, false);
  expect([stays.top, stays.available.height]).toEqual([483, 325]);
});

test("a context menu asked for from the keyboard opens at a point inside its trigger", () => {
  const area = rect(5, 5, 1444, 803);
  const options: Placing = { align: "start", offset: -5, alignOffset: 2, anchorInset: 8, collisionSide: "shift", collisionAlign: "flip" };
  const left = (from: number, width: number, rtl = false) => place(rect(from, 100, width, 28), size(221, 200), area, options, rtl).left;
  expect([left(1418, 28), left(1418, 0), left(700, 28)]).toEqual([1203, 1203, 710]);
  expect([left(700, 28, true), left(8, 28, true)]).toEqual([497, 30]);
});

test("the area is the part of the window inside the boundary, less the padding", () => {
  expect(overlap(rect(0, 0, 1000, 800), rect(200, 48, 900, 900))).toEqual(rect(200, 48, 800, 752));
  expect(overlap(rect(0, 0, 1000, 800), rect(1200, 900, 10, 10))).toMatchObject(size(0, 0));
  expect(inset(rect(200, 48, 800, 752), { top: 4, right: 8, bottom: 4, left: 8 })).toEqual(rect(208, 52, 784, 744));
});
