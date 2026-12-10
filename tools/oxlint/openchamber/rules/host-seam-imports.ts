import { dirname, resolve } from "node:path";

import { defineRule } from "@oxlint/plugins";

import type { ESTree } from "@oxlint/plugins";

import { toPosix } from "../shared/scope.ts";

const SEAMS = ["/packages/ui/src/lib/runtime-switch", "/packages/ui/src/stores/utils/safeStorage", "/packages/ui/src/lib/buildEnv"];

export const hostSeamImportsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Import the host seams (runtime-switch, safeStorage, buildEnv) through the @/ alias.",
    },
    messages: {
      relative:
        "Import {{seam}} as '@/{{path}}', not by a relative path. The native shell (packages/nsh) replaces this module with its own host implementation through an alias on the '@/' specifier, and a relative import would load the browser one. See packages/nsh/DOCUMENTATION.md, App state.",
    },
  },
  createOnce(context) {
    const check = (source: ESTree.Node | null | undefined) => {
      if (!source || source.type !== "Literal" || typeof source.value !== "string") return;
      if (!source.value.startsWith(".")) return;
      const filename = toPosix(context.filename);
      if (!filename.includes("/packages/ui/src/")) return;
      const target = toPosix(resolve(dirname(context.filename), source.value)).replace(/\.tsx?$/, "");
      const seam = SEAMS.find((candidate) => target.endsWith(candidate));
      if (!seam) return;
      const path = seam.slice("/packages/ui/src/".length);
      context.report({ node: source, messageId: "relative", data: { seam: path.split("/").at(-1) ?? path, path } });
    };
    return {
      ImportDeclaration: (node) => check(node.source),
      ExportNamedDeclaration: (node) => check(node.source),
      ExportAllDeclaration: (node) => check(node.source),
      ImportExpression: (node) => check(node.source),
    };
  },
});
