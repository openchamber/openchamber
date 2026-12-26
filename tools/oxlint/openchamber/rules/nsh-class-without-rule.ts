import { readFileSync } from "node:fs";
import { defineRule } from "@oxlint/plugins";

import { type Sheet, type Stranger, strangersTo } from "../../../../packages/nsh/tools/page-css/strangers.ts";

let find: ((source: string) => Stranger[]) | undefined;

function strangers(source: string): Stranger[] {
  if (!find) {
    const sheet: Sheet = JSON.parse(readFileSync(new URL("../../../../packages/nsh/tests/ui/page-classes.cases.json", import.meta.url), "utf8"));
    find = strangersTo(sheet);
  }
  return find(source);
}

export const nshClassWithoutRuleRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Require a rule in the page's stylesheet for every class of packages/nsh.",
    },
    messages: {
      noRule:
        "`{{word}}` has no rule in the stylesheet that the web app's page elements use, so it would draw nothing there. Run `bun tools/page-css/generate.mjs` in packages/nsh (src/web/page/DOCUMENTATION.md, *Rules of the stylesheet*).",
    },
  },
  createOnce(context) {
    return {
      Program() {
        for (const { word, at } of strangers(context.sourceCode.text)) {
          context.report({ loc: { start: context.sourceCode.getLocFromIndex(at), end: context.sourceCode.getLocFromIndex(at + 1) }, messageId: "noRule", data: { word } });
        }
      },
    };
  },
});
