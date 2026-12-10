import { describe, expect, test } from "bun:test";
import { MARKDOWN_ALERT_KINDS, markdownAlertKind, remarkAlerts } from "@/components/chat/markdown/remarkAlerts";
const text = (value) => ({ type: "text", value });
const para = (...children) => ({ type: "paragraph", children });
const quote = (children, data) => {
  const node = { type: "blockquote", children };
  if (data)
    node.data = data;
  return node;
};
const run = (children) => {
  const tree = { type: "root", children };
  remarkAlerts()(tree);
  return tree;
};

describe("MARKDOWN_ALERT_KINDS", () => {
  test("value", () => {
    expect(MARKDOWN_ALERT_KINDS);
  });
});

describe("markdownAlertKind", () => {
  for (const value of ["note", "tip", "important", "warning", "caution", "NOTE", "danger", "", null, undefined, 1, true, ["note"]]) {
    test(JSON.stringify(value) ?? "undefined", () => {
      expect(markdownAlertKind(value));
    });
  }
});

describe("remarkAlerts", () => {
  test("empty root", () => {
    expect(run([]));
  });
  test("note with text on next line", () => {
    expect(run([quote([para(text(`[!NOTE]
Body text`))])]));
  });
  test("tip with CRLF and trailing spaces", () => {
    expect(run([quote([para(text(`[!tip] 	\r
Body`))])]));
  });
  test("marker only paragraph removed", () => {
    expect(run([quote([para(text("[!WARNING]")), para(text("second"))])]));
  });
  test("marker followed by break", () => {
    expect(run([quote([para(text("[!Caution]"), { type: "break" }, text("after break"))])]));
  });
  test("marker followed by emphasis", () => {
    expect(run([quote([para(text(`[!important]
`), { type: "emphasis", children: [text("em")] })])]));
  });
  test("marker with text on the same line is not an alert", () => {
    expect(run([quote([para(text("[!NOTE] inline"))])]));
  });
  test("unknown kind", () => {
    expect(run([quote([para(text(`[!DANGER]
x`))])]));
  });
  test("first child not a paragraph", () => {
    expect(run([quote([{ type: "code", value: "[!NOTE]" }])]));
  });
  test("first inline not text", () => {
    expect(run([quote([para({ type: "strong", children: [text("[!NOTE]")] })])]));
  });
  test("empty blockquote", () => {
    expect(run([quote([])]));
  });
  test("keeps existing data", () => {
    expect(run([quote([para(text(`[!NOTE]
x`))], { hName: "aside", hProperties: { className: ["q"] } })]));
  });
  test("nested blockquote in list", () => {
    expect(run([{ type: "list", children: [{ type: "listItem", children: [quote([para(text(`[!TIP]
nested`))])] }] }]));
  });
  test("quote inside quote", () => {
    expect(run([quote([para(text(`[!NOTE]
outer`)), quote([para(text(`[!WARNING]
inner`))])])]));
  });
});
