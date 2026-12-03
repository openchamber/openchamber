import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

import { isTestFile, isUnder } from "../shared/scope.ts";

const OPENDIR = new Set(["opendir", "opendirSync"]);
const OWNERS = ["/packages/web/server/lib/directory-reachability/index.ts"];

const nameOf = (node: ESTree.Node) => {
  if (node.type === "Identifier") return node.name;
  if (node.type === "Literal" && typeof node.value === "string") return node.value;
  if (node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier") return node.property.name;
  return "";
};

export const noOpendirRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Disallow fs.opendir in code that runs inside the desktop app's main process.",
    },
    messages: {
      opendir:
        "On Windows inside Electron, opendir on a folder that cannot be opened can return success without a directory, and Node crashes the whole app writing through it. List the folder with fs.promises.readdir, or open it with fs.promises.open to check that it answers. See packages/web/server/lib/directory-reachability/DOCUMENTATION.md.",
    },
  },
  createOnce(context) {
    const skip = () =>
      isTestFile(context.filename) ||
      isUnder(context.filename, OWNERS) ||
      /from\s+["']vitest["']/.test(context.sourceCode.text);
    return {
      CallExpression(node) {
        if (!skip() && OPENDIR.has(nameOf(node.callee))) context.report({ node: node.callee, messageId: "opendir" });
      },
      ImportSpecifier(node) {
        if (!skip() && OPENDIR.has(nameOf(node.imported))) context.report({ node, messageId: "opendir" });
      },
      Property(node) {
        if (skip() || node.parent?.type !== "ObjectPattern") return;
        if (OPENDIR.has(nameOf(node.key))) context.report({ node, messageId: "opendir" });
      },
    };
  },
});
