import { describe, expect, test } from "bun:test";
import { publishTitlebarControlsWidth, titlebarControlsWidthReaderRef } from "@/components/layout/titlebarControlsWidth";
const fakeElement = (log, name) => {
  const props = new Map;
  return {
    style: {
      getPropertyValue: (key) => props.get(key) ?? "",
      setProperty: (key, value) => {
        log.push(`${name} set ${key}=${value}`);
        props.set(key, value);
      },
      removeProperty: (key) => {
        log.push(`${name} remove ${key}`);
        props.delete(key);
        return "";
      }
    }
  };
};

describe("titlebarControlsWidth", () => {
  test("null node", () => {
    expect(titlebarControlsWidthReaderRef(null));
  });
  test("publish and readers in sequence", () => {
    const log = [];
    const a = fakeElement(log, "a");
    const b = fakeElement(log, "b");
    const detachA = titlebarControlsWidthReaderRef(a);
    expect(detachA instanceof Function);
    expect(log.splice(0));
    publishTitlebarControlsWidth(80.4);
    expect(log.splice(0));
    publishTitlebarControlsWidth(80);
    expect(log.splice(0));
    const detachB = titlebarControlsWidthReaderRef(b);
    expect(log.splice(0));
    publishTitlebarControlsWidth(120.6);
    expect(log.splice(0));
    detachA?.();
    publishTitlebarControlsWidth(0);
    expect(log.splice(0));
    publishTitlebarControlsWidth(-3.5);
    expect(log.splice(0));
    publishTitlebarControlsWidth(Number.NaN);
    expect(log.splice(0));
    detachB?.();
    publishTitlebarControlsWidth(10);
    expect(log.splice(0));
  });
});
