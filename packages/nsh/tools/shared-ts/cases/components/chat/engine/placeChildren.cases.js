import { describe, expect, test } from "bun:test";
import { placeChildren } from "@/components/chat/engine/placeChildren";

class FakeNode {
  name;
  parent = null;
  constructor(name) {
    this.name = name;
  }
  get nextSibling() {
    if (!this.parent)
      return null;
    const list = this.parent.children;
    return list[list.indexOf(this) + 1] ?? null;
  }
  remove() {
    if (!this.parent)
      return;
    const list = this.parent.children;
    list.splice(list.indexOf(this), 1);
    this.parent.log.push(`remove ${this.name}`);
    this.parent = null;
  }
}

class FakeParent {
  children = [];
  log = [];
  get firstChild() {
    return this.children[0] ?? null;
  }
  insertBefore(node, before) {
    if (node.parent) {
      const old = node.parent.children;
      old.splice(old.indexOf(node), 1);
    }
    const index = before ? this.children.indexOf(before) : this.children.length;
    this.children.splice(index, 0, node);
    node.parent = this;
    this.log.push(`insert ${node.name} before ${before ? before.name : "end"}`);
  }
}
const setup = (initial) => {
  const parent = new FakeParent;
  const nodes = new Map;
  const get = (name) => {
    let node = nodes.get(name);
    if (!node)
      nodes.set(name, node = new FakeNode(name));
    return node;
  };
  for (const name of initial)
    parent.insertBefore(get(name), null);
  parent.log = [];
  const place = (wanted) => {
    placeChildren(parent, wanted.map(get));
    return { children: parent.children.map((n) => n.name), log: parent.log.splice(0) };
  };
  return place;
};

describe("placeChildren", () => {
  test("empty to empty", () => {
    expect(setup([])([]));
  });
  test("empty to list", () => {
    expect(setup([])(["a", "b", "c"]));
  });
  test("same order is untouched", () => {
    expect(setup(["a", "b", "c"])(["a", "b", "c"]));
  });
  test("remove all", () => {
    expect(setup(["a", "b"])([]));
  });
  test("drop stale in the middle", () => {
    expect(setup(["a", "x", "b"])(["a", "b"]));
  });
  test("drop stale at the end", () => {
    expect(setup(["a", "b", "x", "y"])(["a", "b"]));
  });
  test("reorder", () => {
    expect(setup(["a", "b", "c"])(["c", "a", "b"]));
  });
  test("reverse", () => {
    expect(setup(["a", "b", "c", "d"])(["d", "c", "b", "a"]));
  });
  test("insert new among existing", () => {
    expect(setup(["a", "c"])(["a", "b", "c", "d"]));
  });
  test("mix of stale, new and moved", () => {
    expect(setup(["x", "a", "y", "b", "z"])(["b", "n", "a"]));
  });
  test("repeated calls", () => {
    const place = setup(["a"]);
    expect(place(["a", "b"]));
    expect(place(["b"]));
    expect(place(["c", "b", "a"]));
  });
});
