import { defineRule } from "@oxlint/plugins";

// `platform.os` anywhere in an expression's test.
const mentionsPlatformOs = (node: unknown): boolean => {
  if (!node || typeof node !== "object") return false;
  const value = node as { type?: string; object?: { name?: string }; property?: { name?: string } };
  if (value.type === "MemberExpression" && value.object?.name === "platform" && value.property?.name === "os") return true;
  return Object.entries(node).some(([key, child]) => key !== "parent" && (Array.isArray(child) ? child.some(mentionsPlatformOs) : mentionsPlatformOs(child)));
};

/** Flag a font family picked by platform in the native port's UI. */
export const nshPlatformFontRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Disallow choosing a font family by platform in packages/nsh UI code.",
    },
    messages: {
      platformFont:
        "A font family picked for one platform makes that machine's comparison with React pass and the app differ everywhere else. The fallback font a platform takes for a glyph its primary font lacks is an engine difference: triage it with its measured delta (packages/nsh/DOCUMENTATION.md, *Recurring causes in a unit*).",
    },
  },
  createOnce(context) {
    return {
      Property(node) {
        const key = node.key as { name?: string; value?: string };
        if ((key.name ?? key.value) !== "fontFamily") return;
        for (let at = node.parent; at; at = at.parent) {
          if ((at.type === "ConditionalExpression" || at.type === "LogicalExpression" || at.type === "IfStatement") && mentionsPlatformOs("test" in at ? at.test : at.left)) {
            context.report({ node, messageId: "platformFont" });
            return;
          }
          if (at.type === "FunctionDeclaration" || at.type === "ArrowFunctionExpression" || at.type === "FunctionExpression") return;
        }
      },
    };
  },
});
