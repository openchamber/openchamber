import { defineRule } from "@oxlint/plugins";

import { isTestFile, isUnder } from "../shared/scope.ts";

const OWNERS = ["/packages/web/server/lib/git/simple-git-loader.ts"];

export const noDirectSimpleGitRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Load simple-git only through the server's loader, which starts its git processes in the helper process.",
    },
    messages: {
      direct:
        "Import simpleGit from packages/web/server/lib/git/simple-git-loader.ts. A simple-git loaded any other way starts git with fork() on the server's thread, which on Linux holds every request for tens of milliseconds per git command. See packages/web/server/lib/git-process/DOCUMENTATION.md.",
    },
  },
  createOnce(context) {
    const skip = () => isTestFile(context.filename) || context.filename.endsWith(".d.ts") || isUnder(context.filename, OWNERS);
    return {
      ImportDeclaration(node) {
        if (skip() || node.source.value !== "simple-git" || node.importKind === "type") return;
        if (node.specifiers.length > 0 && node.specifiers.every((specifier) => specifier.type === "ImportSpecifier" && specifier.importKind === "type")) return;
        context.report({ node, messageId: "direct" });
      },
      ImportExpression(node) {
        if (!skip() && node.source.type === "Literal" && node.source.value === "simple-git") context.report({ node, messageId: "direct" });
      },
    };
  },
});
