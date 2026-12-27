import { describe, expect, open, test } from "nsh/test";

import { t } from "../../../../../../src/lib/i18n";

const COPY_FAILED = t("filesView.toast.copyFailed");

describe("copying from an open file", () => {
  for (const { what, copied, toast } of [
    { what: "path", copied: "src/a.ts", toast: t("sidebarFilesTree.toast.pathCopied") },
    { what: "contents", copied: "const a = 1;\n", toast: t("filesView.editor.toast.contentsCopied") },
  ]) {
    test(`a copied ${what} shows the check mark on its button and a toast from the menu`, async () => {
      const app = await open("./useFileClipboard-app.tsx");
      await app.press(`id:${what}-button`);
      await app.waitFor(`text:${what}: check`);
      expect(app.clipboard()).toBe(copied);
      expect(app.texts()).not.toContain(toast);
      await app.press(`id:${what}-menu`);
      await app.waitFor(`text:${toast}`);
      expect(app.texts()).not.toContain(COPY_FAILED);
    });

    test(`a refused clipboard says copying the ${what} failed and shows no success`, async () => {
      // NSH answers a refused write with "failed" instead of rejecting.
      const app = await open("./useFileClipboard-app.tsx", { modules: { nsh: { "Clipboard.writeText": () => "failed" } } });
      await app.press(`id:${what}-button`);
      await app.waitFor(`text:${COPY_FAILED}`);
      expect(app.texts()).toContain(`${what}: copy`);
      await app.press(`id:${what}-menu`);
      await app.waitUntil(() => app.texts().filter((text) => text === COPY_FAILED).length === 2);
      expect(app.texts()).not.toContain(toast);
    });
  }
});
