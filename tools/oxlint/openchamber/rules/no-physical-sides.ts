import { defineRule } from "@oxlint/plugins";

import { insideClassList } from "../shared/class-list.ts";

// A physical horizontal Tailwind class (`ml-`, `pr-`, `left-`, `text-right`,
// `rounded-l`, `border-r`...) inside a class list. `left-1/2` stays allowed: it
// centres together with `-translate-x-1/2`, which only works physically.
const PHYSICAL_CLASS = new RegExp(
  "(^|[\\s:!])-?(m[lr]|p[lr]|left|right|scroll-[mp][lr])-(?!1/2)(\\d|\\[|\\(|(auto|px|full)(?=$|[\\s!]))" +
    "|(^|[\\s:!])text-(left|right)(?=$|[\\s!])" +
    "|(^|[\\s:!])(rounded-(l|r|tl|tr|bl|br)|border-(l|r))(?=$|[\\s!-])",
);

/** Flag physical horizontal classes in class lists, so the layout mirrors in right-to-left locales. */
export const noPhysicalSidesRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Disallow physical horizontal Tailwind classes in class lists; use logical sides.",
    },
    messages: {
      physicalSide:
        "Use logical sides (ms/me, ps/pe, inset-s/inset-e, text-start/end, rounded-s/e, border-s/e) so the layout mirrors in Arabic and Hebrew. A side that is physical on purpose takes an oxlint-disable-next-line comment saying why; see the rtl-layout skill.",
    },
  },
  createOnce(context) {
    return {
      Literal(node) {
        if (typeof node.value !== "string" || !PHYSICAL_CLASS.test(node.value)) return;
        if (insideClassList(node)) context.report({ node, messageId: "physicalSide" });
      },
      TemplateElement(node) {
        if (!PHYSICAL_CLASS.test(node.value.raw)) return;
        if (insideClassList(node)) context.report({ node, messageId: "physicalSide" });
      },
    };
  },
});
