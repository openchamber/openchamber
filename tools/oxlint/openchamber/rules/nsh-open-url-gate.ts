import { defineRule } from "@oxlint/plugins";

import type { ESTree } from "@oxlint/plugins";

import { toPosix } from "../shared/scope.ts";

const SOURCE = "/packages/nsh/src/";
const ENGINE = new Set(["nsh", "nsh/device"]);
const GATE = new Set(["host/open-url.ts", "host/open-app-link.ts"]);
const CONFIRMED = new Set(["state/app-link-confirmation.ts", "app/guests/open-address.ts", "desktop/bridge.ts"]);

const ANSWERED = new Set(["ui/app-link-confirm-dialog.tsx", "app/shell/app-questions.tsx"]);
const ANSWERS = ["chosenAppLink", "settleAppLinkConfirmation"];

const nameOf = (node: ESTree.Node): string | null =>
  node.type === "Identifier" ? node.name : node.type === "Literal" && typeof node.value === "string" ? node.value : null;

const pathOf = (source: ESTree.Node | null | undefined): string | null => {
  if (source?.type === "TemplateLiteral" && source.expressions.length === 0) return source.quasis[0]?.value.cooked ?? null;
  return source?.type === "Literal" && typeof source.value === "string" ? source.value : null;
};

export const nshOpenUrlGateRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Open addresses in packages/nsh through its gate, never with the engine's openUrl." },
    messages: {
      engine:
        "Import openUrl from src/host/open-url.ts. The app grants the engine every scheme, so its own openUrl would open another app from any link without a question. The gate opens only web pages and mail; for a link in a text use openPressedLink of src/state/app-link-confirmation.ts, which asks first.",
      confirmed:
        "Only the places where the person has already agreed may open another app: the confirmation, an extension's approved schemes and Open in app. Use openAppLinkWithConfirmation of src/state/app-link-confirmation.ts, or add the new place to nsh-open-url-gate after a security review.",
      answer:
        "Only the confirmation dialog may answer for the person: chosenAppLink and settleAppLinkConfirmation open another app without a question. Use openAppLinkWithConfirmation or openPressedLink, which ask first.",
    },
  },
  createOnce(context) {
    const place = () => {
      const filename = toPosix(context.filename);
      const at = filename.lastIndexOf(SOURCE);
      return at < 0 ? null : filename.slice(at + SOURCE.length);
    };
    const check = (node: ESTree.Node, source: ESTree.Node | null | undefined, names: readonly (string | null)[]) => {
      const file = place();
      const from = pathOf(source);
      if (file === null || from === null) return;
      const passesOn = node.type !== "ImportDeclaration" && node.type !== "ImportExpression";
      if (ENGINE.has(from) && !GATE.has(file) && (names.includes("*") || names.includes("openUrl"))) context.report({ node, messageId: "engine" });
      if (/(^|\/)open-app-link(\.ts)?$/.test(from) && (passesOn || !CONFIRMED.has(file))) context.report({ node, messageId: "confirmed" });
      if (/(^|\/)(app-link-confirmation|appLinkConfirmation)(\.ts)?$/.test(from) && (passesOn || !ANSWERED.has(file))
        && (names.includes("*") || ANSWERS.some((name) => names.includes(name)))) context.report({ node, messageId: "answer" });
    };
    return {
      ImportDeclaration: (node) => check(node, node.source, node.importKind === "type" ? [] : node.specifiers.map((specifier) =>
        specifier.type === "ImportSpecifier" ? nameOf(specifier.imported) : "*")),
      ExportNamedDeclaration: (node) => check(node, node.source, node.specifiers.map((specifier) => nameOf(specifier.local))),
      ExportAllDeclaration: (node) => check(node, node.source, ["*"]),
      ImportExpression: (node) => check(node, node.source, ["*"]),
    };
  },
});
