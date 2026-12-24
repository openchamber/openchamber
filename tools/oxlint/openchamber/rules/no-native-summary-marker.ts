import { defineRule } from "@oxlint/plugins";

/** Flag <summary> elements that keep the browser's own triangle instead of the app's chevron icon. */
export const noNativeSummaryMarkerRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Disallow the browser's disclosure triangle; use DisclosureSummary.",
    },
    messages: {
      nativeMarker:
        "A plain <summary> draws the browser's triangle instead of the app's chevron. Use DisclosureSummary from components/ui/disclosure-summary, or hide the marker with list-none and draw an Icon.",
    },
  },
  createOnce(context) {
    return {
      JSXOpeningElement(node) {
        if (node.name.type !== "JSXIdentifier" || node.name.name !== "summary") return;
        if (node.attributes.some((attribute) => attribute.type === "JSXSpreadAttribute")) return;
        if (!/\blist-none\b/.test(context.sourceCode.getText(node))) context.report({ node, messageId: "nativeMarker" });
      },
    };
  },
});
