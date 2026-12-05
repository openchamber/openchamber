import { defineRule } from "@oxlint/plugins";

import { isTestFile, isUiSource, isUnder } from "../shared/scope.ts";

const OWNERS = ["/packages/ui/src/lib/spaces/", "/packages/ui/src/lib/locations/"];
const REFUSED = new Set(["isSpaceDirectory", "spaceIdOfDirectory", "spaceDirectoryHeaders"]);

export const noSpaceDirectoryChecksRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Ask a directory's location traits instead of checking for a space directory.",
    },
    messages: {
      refused:
        "Ask the location's traits (`traitsOf` in lib/locations/traits.ts) or compare `upstreamKeyOf`. A directory can be local, in a space or on another machine, and a check for a space misses the machine. See packages/ui/src/lib/locations/DOCUMENTATION.md.",
    },
  },
  createOnce(context) {
    const skip = () => !isUiSource(context.filename) || isTestFile(context.filename) || isUnder(context.filename, OWNERS);
    return {
      ImportDeclaration(node) {
        if (skip()) return;
        for (const specifier of node.specifiers) {
          if (specifier.type === "ImportSpecifier" && specifier.imported.type === "Identifier" && REFUSED.has(specifier.imported.name)) {
            context.report({ node: specifier, messageId: "refused" });
          }
        }
      },
    };
  },
});
