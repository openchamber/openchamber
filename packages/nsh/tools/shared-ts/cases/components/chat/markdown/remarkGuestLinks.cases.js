import { describe, expect, test } from "bun:test";
import { remarkGuestLinks } from "@/components/chat/markdown/remarkGuestLinks";

const rule = (keys, itemTemplate = "https://tracker.example/browse/{id}") => ({
  guestId: "tracker",
  action: "open",
  keys,
  urls: { origin: "https://tracker.example", identifierPattern: "[A-Z]+-\\d+", patterns: [{ path: "/browse/{id}" }], itemTemplate },
});
const paragraph = (...children) => ({ type: "root", children: [{ type: "paragraph", children }] });
const run = (rules, tree) => {
  remarkGuestLinks(rules)(tree);
  return tree;
};

describe("remarkGuestLinks", () => {
  test("no rules leaves the tree alone", () => {
    expect(run([], paragraph({ type: "text", value: "see ABC-12 here" })));
  });
  test("links a claimed identifier inside text", () => {
    expect(run([rule(["ABC"])], paragraph({ type: "text", value: "see ABC-12 and ABC-7." })));
  });
  test("skips code, links and raw anchors", () => {
    expect(run([rule(["ABC"])], paragraph(
      { type: "inlineCode", value: "ABC-1" },
      { type: "link", url: "x", children: [{ type: "text", value: "ABC-2" }] },
      { type: "html", value: "<a href=\"y\">" },
      { type: "text", value: "ABC-3 inside" },
      { type: "html", value: "</a>" },
      { type: "text", value: "ABC-4 after" },
    )));
  });
  test("longer keys win and lookalikes stay text", () => {
    expect(run([rule(["AB", "ABC"])], paragraph({ type: "text", value: "ABC-9 AB-3 xABC-4 ABC-5.6" })));
  });
});
