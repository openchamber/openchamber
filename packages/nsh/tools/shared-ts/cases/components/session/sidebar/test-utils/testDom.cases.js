import { describe, expect, test } from "bun:test";
import { installHookTestDom } from "@/components/session/sidebar/test-utils/testDom";
const g = globalThis;
const snapshot = () => ({
  document: g.document !== undefined,
  window: g.window === globalThis,
  element: g.Element instanceof Function,
  htmlElement: g.HTMLElement instanceof Function,
  actEnvironment: g.IS_REACT_ACT_ENVIRONMENT
});

describe("installHookTestDom", () => {
  test("installs and restores globals", () => {
    const before = snapshot();
    const dom = installHookTestDom();
    const during = snapshot();
    const documentStub = g.document;
    const facts = {
      nodeType: documentStub.nodeType,
      body: documentStub.body === dom.container,
      documentElement: documentStub.documentElement === dom.container,
      defaultView: documentStub.defaultView === globalThis,
      activeElement: documentStub.activeElement,
      querySelectorAll: documentStub.querySelectorAll(),
      textNode: documentStub.createTextNode("x"),
      containerIsElement: dom.container instanceof g.Element
    };
    dom.restore();
    expect(during);
    expect(facts);
    expect(JSON.stringify(snapshot()) === JSON.stringify(before));
  });
  test("container fields", () => {
    const dom = installHookTestDom();
    const container = dom.container;
    const fields = {
      nodeType: container.nodeType,
      tagName: container.tagName,
      nodeName: container.nodeName,
      namespaceURI: container.namespaceURI,
      parentNode: container.parentNode,
      childNodes: container.childNodes,
      getAttribute: container.getAttribute("id"),
      hasAttribute: container.hasAttribute("id"),
      contains: container.contains(container),
      compare: container.compareDocumentPosition(container),
      style: container.style.getPropertyValue("color")
    };
    dom.restore();
    expect(fields);
  });
  test("child list methods", () => {
    const dom = installHookTestDom();
    const container = dom.container;
    const doc = g.document;
    const first = doc.createElement("div");
    const second = doc.createElementNS("ns", "span");
    const steps = [];
    container.appendChild(first);
    steps.push(container.childNodes.length);
    container.insertBefore(second, first);
    steps.push(container.childNodes.length);
    const removed = container.removeChild(first);
    steps.push(container.childNodes.length);
    container.removeChild(first);
    steps.push(container.childNodes.length);
    const facts = { steps, removedIsFirst: removed === first, remainingIsSecond: container.childNodes[0] === second, ownerDocument: first.ownerDocument === doc };
    dom.restore();
    expect(facts);
  });
  test("storage is installed when given", () => {
    const hadStorage = "localStorage" in globalThis;
    const original = g.localStorage;
    const storage = { getItem: () => "stored" };
    const dom = installHookTestDom(storage);
    const during = g.localStorage === storage;
    dom.restore();
    expect({ during, restored: hadStorage ? g.localStorage === original : !("localStorage" in globalThis) });
  });
});
