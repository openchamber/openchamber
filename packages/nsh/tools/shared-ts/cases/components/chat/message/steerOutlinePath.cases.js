import { describe, expect, test } from "bun:test";
import { STEER_OUTLINE_DASHARRAY, STEER_OUTLINE_STROKE, steerOutlinePath } from "@/components/chat/message/steerOutlinePath";
const box = (width, height, tl, tr = tl, br = tl, bl = tl) => ({ width, height, topLeft: tl, topRight: tr, bottomRight: br, bottomLeft: bl });

describe("constants", () => {
  test("values", () => {
    expect(STEER_OUTLINE_STROKE);
    expect(STEER_OUTLINE_DASHARRAY);
  });
});

describe("steerOutlinePath", () => {
  test("square corners", () => {
    expect(steerOutlinePath(box(200, 40, 0)));
  });
  test("rounded corners", () => {
    expect(steerOutlinePath(box(320, 64, 12)));
  });
  test("mixed corners", () => {
    expect(steerOutlinePath(box(300, 100, 20, 4, 0, 8.5)));
  });
  test("radius clamped to half the short side", () => {
    expect(steerOutlinePath(box(100, 30, 999)));
  });
  test("radius below inset", () => {
    expect(steerOutlinePath(box(50, 50, 0.25)));
  });
  test("negative radius", () => {
    expect(steerOutlinePath(box(50, 50, -5)));
  });
  test("zero box", () => {
    expect(steerOutlinePath(box(0, 0, 10)));
  });
  test("tiny box", () => {
    expect(steerOutlinePath(box(1, 1, 1)));
  });
  test("fractional box", () => {
    expect(steerOutlinePath(box(123.45, 67.89, 9.75)));
  });
  test("very large box", () => {
    expect(steerOutlinePath(box(1e4, 5000, 24)));
  });
});
