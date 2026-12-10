import { describe, expect, test } from "bun:test";
import {
  MAX_SNAPSHOT_ELEMENTS,
  MAX_SNAPSHOT_TEXT_CHARS,
  STALE_ELEMENT_CODE,
  buildDraggableScript,
  buildElementExpression,
  buildFieldValueScript,
  buildFileInputScript,
  buildFindByTextScript,
  buildFocusFieldScript,
  buildFocusScript,
  buildHtmlDragScript,
  buildInspectScript,
  buildPointScript,
  buildQuietScript,
  buildScrollScript,
  buildScrollToScript,
  buildSelectScript,
  buildSnapshotScript,
  buildWaitConditionScript
} from "@/lib/browser/pageActions";
const byId = { id: 7, doc: "123-abc" };
const bySelector = { selector: 'button[data-testid="save"]' };
const byText = { text: "Зберегти \uD83D\uDCBE" };
const tail = (script) => script.slice(script.indexOf("var resolveTarget"));

describe("constants", () => {
  test("values", () => {
    expect({ MAX_SNAPSHOT_TEXT_CHARS, MAX_SNAPSHOT_ELEMENTS, STALE_ELEMENT_CODE });
  });
});

describe("buildSnapshotScript", () => {
  test("defaults, full script", () => {
    expect(buildSnapshotScript());
  });
  test("scoped with limits", () => {
    expect(tail(buildSnapshotScript({ selector: "[role=dialog]", maxElements: 5, maxTextChars: 100 })));
  });
  test("selector with quotes and newline", () => {
    expect(tail(buildSnapshotScript({ selector: `a[title="x
y"]` })));
  });
  test("zero limits", () => {
    expect(tail(buildSnapshotScript({ maxElements: 0, maxTextChars: 0 })));
  });
});

describe("buildFindByTextScript", () => {
  test("plain and special text", () => {
    expect(["Sign in", "", `it's "quoted"`, "</script>"].map((text) => tail(buildFindByTextScript(text))));
  });
});

describe("buildPointScript", () => {
  test("each target kind", () => {
    expect([byId, bySelector, byText].map((target) => tail(buildPointScript(target))));
  });
  test("requireEnabled false", () => {
    expect(tail(buildPointScript(byId, { requireEnabled: false })));
  });
});

describe("element builders", () => {
  test("focus field", () => {
    expect([byId, byText].map((target) => tail(buildFocusFieldScript(target))));
  });
  test("focus", () => {
    expect(tail(buildFocusScript(bySelector)));
  });
  test("draggable", () => {
    expect(tail(buildDraggableScript(byId)));
  });
  test("html drag", () => {
    expect(tail(buildHtmlDragScript(byId, byText)));
  });
  test("field value", () => {
    expect(tail(buildFieldValueScript(bySelector)));
  });
  test("file input", () => {
    expect(tail(buildFileInputScript(byId)));
  });
  test("element expression", () => {
    expect(tail(buildElementExpression(byText)));
  });
  test("scroll to", () => {
    expect(tail(buildScrollToScript(byId)));
  });
  test("inspect", () => {
    expect(tail(buildInspectScript(bySelector)));
  });
});

describe("buildSelectScript", () => {
  test("by label", () => {
    expect(tail(buildSelectScript(byId, { label: "Option A" })));
  });
  test("by value", () => {
    expect(tail(buildSelectScript(byId, { value: "a" })));
  });
  test("both given", () => {
    expect(tail(buildSelectScript(byId, { label: "A", value: "a" })));
  });
  test("neither given", () => {
    expect(tail(buildSelectScript(byId, {})));
  });
  test("empty label counts as given", () => {
    expect(tail(buildSelectScript(bySelector, { label: "" })));
  });
});

describe("buildScrollScript", () => {
  test("directions", () => {
    expect(["down", "up", "top", "bottom", "sideways"].map((direction) => tail(buildScrollScript({ direction }))));
  });
});

describe("buildWaitConditionScript", () => {
  test("text", () => {
    expect(tail(buildWaitConditionScript({ text: "Loaded" })));
  });
  test("target", () => {
    expect(tail(buildWaitConditionScript({ target: byId })));
  });
  test("neither", () => {
    expect(tail(buildWaitConditionScript({})));
  });
});

describe("buildQuietScript", () => {
  test("values", () => {
    expect(tail(buildQuietScript({ quietMs: 500, maxMs: 5000 })));
  });
  test("zero", () => {
    expect(tail(buildQuietScript({ quietMs: 0, maxMs: 0 })));
  });
});

describe("script shape", () => {
  test("wrapped as an IIFE", () => {
    const script = buildFocusScript(byId);
    expect([script.slice(0, 8), script.slice(-5), script.length]);
  });
});
