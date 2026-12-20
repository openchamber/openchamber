import { defineRule } from "@oxlint/plugins";

import { insideClassList } from "../shared/class-list.ts";

// A hover-only control shown by `focus-within:` (or `group-focus-within:`,
// `peer-focus-within:`): opacity, visibility, display or pointer events.
const FOCUS_WITHIN_REVEAL = /(^|[\s!])(?:[\w-]+:)*(?:(?:group|peer)(?:\/[\w-]+)?-)?focus-within:!?(opacity-|visible|invisible|hidden|flex|block|inline|grid|pointer-events-)/;

/** Flag hover-only controls revealed on focus-within, which a mouse click leaves showing. */
export const noFocusWithinRevealRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Disallow revealing hover-only controls with focus-within; use has-[:focus-visible].",
    },
    messages: {
      focusWithinReveal:
        "A clicked button keeps focus, so a control shown on focus-within stays on screen after the pointer leaves. Reveal it for keyboard focus only: has-[:focus-visible]: (group-has-[:focus-visible]: from a group).",
    },
  },
  createOnce(context) {
    return {
      Literal(node) {
        if (typeof node.value !== "string" || !FOCUS_WITHIN_REVEAL.test(node.value)) return;
        if (insideClassList(node)) context.report({ node, messageId: "focusWithinReveal" });
      },
      TemplateElement(node) {
        if (!FOCUS_WITHIN_REVEAL.test(node.value.raw)) return;
        if (insideClassList(node)) context.report({ node, messageId: "focusWithinReveal" });
      },
    };
  },
});
