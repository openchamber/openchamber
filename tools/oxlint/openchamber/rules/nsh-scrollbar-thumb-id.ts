import { defineRule } from "@oxlint/plugins";

/** Flag a test id on nsh/base's Scrollbar, which names its track and not its thumb. */
export const nshScrollbarThumbIdRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Disallow testID on nsh/base's Scrollbar; name the thumb with thumbTestID.",
    },
    messages: {
      trackId:
        "Scrollbar's testID names the whole track, so a layout dump compares React's thumb with the track (taller, no fill, no radius). Name the thumb with thumbTestID (patches/nsh/0003-scrollbar-thumb-test-id.patch).",
    },
  },
  createOnce(context) {
    return {
      JSXOpeningElement(node) {
        const name = node.name as { type: string; name?: string };
        if (name.type !== "JSXIdentifier" || name.name !== "Scrollbar") return;
        for (const attribute of node.attributes) {
          const id = attribute.type === "JSXAttribute" ? (attribute.name as { name?: string }).name : undefined;
          if (id === "testID") context.report({ node: attribute, messageId: "trackId" });
        }
      },
    };
  },
});
