import { describe, expect, test } from "bun:test";
import {
  publishComposerInsets,
  publishFloatingPanelClearance,
  readFloatingPanelTailReserve,
  registerComposerInsetReader,
  registerFloatingPanelClearanceReader,
  withdrawComposerInsets,
  withdrawFloatingPanelClearance
} from "@/components/chat/composer/state/composerInsetReaders";

class FakeElement {
  name;
  parent;
  attributes = new Map;
  styleProps = new Map;
  writes = [];
  constructor(name, parent = null) {
    this.name = name;
    this.parent = parent;
  }
  style = {
    getPropertyValue: (property) => this.styleProps.get(property) ?? "",
    setProperty: (property, value) => {
      this.writes.push(`set ${property}=${value}`);
      this.styleProps.set(property, value);
    },
    removeProperty: (property) => {
      this.writes.push(`remove ${property}`);
      this.styleProps.delete(property);
    }
  };
  setAttribute(name, value) {
    this.attributes.set(name, value);
  }
  removeAttribute(name) {
    this.attributes.delete(name);
  }
  contains(other) {
    for (let node = other;node; node = node.parent)
      if (node === this)
        return true;
    return false;
  }
  closest(selector) {
    const attribute = selector.slice(1, -1);
    for (let node = this;node; node = node.parent)
      if (node.attributes.has(attribute))
        return node;
    return null;
  }
  snapshot() {
    return { name: this.name, attributes: [...this.attributes.keys()], style: Object.fromEntries(this.styleProps), writes: this.writes.splice(0) };
  }
}
const el = (e) => e;

describe("null readers", () => {
  test("register null", () => {
    expect(registerComposerInsetReader(null));
    expect(registerFloatingPanelClearanceReader(null));
  });
});

describe("composer insets", () => {
  test("reader registered before publish, then publish, update, withdraw", () => {
    const column = new FakeElement("column");
    const reader = new FakeElement("reader", new FakeElement("mid", column));
    const release = registerComposerInsetReader(el(reader));
    expect(release instanceof Function);
    expect(reader.snapshot());
    publishComposerInsets(el(column), { inset: 120, tailInset: 40.5 });
    expect(column.snapshot());
    expect(reader.snapshot());
    publishComposerInsets(el(column), { inset: 120, tailInset: 0 });
    expect(reader.snapshot());
    withdrawComposerInsets(el(column));
    expect(column.snapshot());
    expect(reader.snapshot());
    release?.();
    publishComposerInsets(el(column), { inset: 1, tailInset: 2 });
    expect(reader.snapshot());
    withdrawComposerInsets(el(column));
  });
  test("reader registered after publish picks the value up", () => {
    const column = new FakeElement("column2");
    publishComposerInsets(el(column), { inset: 64, tailInset: -3 });
    const reader = new FakeElement("late", column);
    const release = registerComposerInsetReader(el(reader));
    expect(reader.snapshot());
    release?.();
    withdrawComposerInsets(el(column));
  });
  test("reader outside the column is untouched", () => {
    const column = new FakeElement("column3");
    const outsider = new FakeElement("outsider");
    const release = registerComposerInsetReader(el(outsider));
    outsider.snapshot();
    publishComposerInsets(el(column), { inset: 10, tailInset: 10 });
    expect(outsider.snapshot());
    release?.();
    withdrawComposerInsets(el(column));
  });
});

describe("floating panel clearance", () => {
  test("read before publish", () => {
    expect(readFloatingPanelTailReserve(el(new FakeElement("bare"))));
  });
  test("publish, read, withdraw", () => {
    const column = new FakeElement("fp");
    const reader = new FakeElement("fpReader", column);
    const release = registerFloatingPanelClearanceReader(el(reader));
    expect(reader.snapshot());
    publishFloatingPanelClearance(el(column), { clearance: 88, tailReserve: 24 });
    expect(column.snapshot());
    expect(reader.snapshot());
    expect(readFloatingPanelTailReserve(el(column)));
    withdrawFloatingPanelClearance(el(column));
    expect(readFloatingPanelTailReserve(el(column)));
    expect(reader.snapshot());
    release?.();
  });
  test("composer reader also reads clearance", () => {
    const column = new FakeElement("both");
    const reader = new FakeElement("bothReader", column);
    const release = registerComposerInsetReader(el(reader));
    publishFloatingPanelClearance(el(column), { clearance: 5, tailReserve: 0 });
    publishComposerInsets(el(column), { inset: 7, tailInset: 8 });
    expect(reader.snapshot());
    expect(readFloatingPanelTailReserve(el(column)));
    release?.();
    withdrawFloatingPanelClearance(el(column));
    withdrawComposerInsets(el(column));
    expect(reader.snapshot());
  });
});
