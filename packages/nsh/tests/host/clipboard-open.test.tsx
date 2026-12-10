import { expect, open, test } from "nsh/test";

type RichItem = { text: string; html?: string | null };

test("navigator.clipboard.write puts an image or rich text on NSH's clipboard, and packages/ui's copy and openExternal run on it", async () => {
  const images: string[] = [];
  const items: RichItem[] = [];
  const opened: string[] = [];
  const app = await open("./clipboard-open-app.tsx", {
    modules: {
      nsh: {
        "Clipboard.writeImage": (source: string) => {
          if (source === "data:image/png;base64,AQ==") throw new Error("ERR_FEATURE_UNAVAILABLE_ON_PLATFORM");
          images.push(source);
        },
        "Clipboard.write": (item: RichItem) => {
          items.push(item);
          return "written";
        },
        openUrl: (url: string) => {
          if (url.startsWith("http://denied.test")) throw new Error("ERR_ACCESS_DENIED: openUrl does not grant http");
          opened.push(url);
          return { opened: true };
        },
      },
    },
  });
  await app.waitUntil(() => app.storage().done === "yes");
  const results = app.storage();

  expect(results.image).toBe("written");
  expect(images).toEqual(["data:image/png;base64,iVBORw0KGgo="]);
  expect(results.imageRefused).toMatch(/^error NotAllowedError: The clipboard refused the image/);
  expect(results.unsupported).toBe("error NotAllowedError: Type application/pdf not supported on write.");

  expect(JSON.parse(results.markdown)).toEqual({ ok: true, method: "clipboard" });
  expect(JSON.parse(results.markdownPlain)).toEqual({ ok: true, method: "clipboard" });
  expect(items).toEqual([
    { text: "**bold**", html: "<b>bold</b>" },
    { text: "bold", html: "<b>bold</b>" },
  ]);

  expect(JSON.parse(results.open)).toEqual([null, null, null, null, null, null, null, null, null, null]);
  expect(opened).toEqual(["https://example.test/docs?q=1", "mailto:team@example.test?subject=Hi"]);
  const warnings = (): string[] => JSON.parse(app.storage().warnings ?? "[]");
  await app.waitUntil(() => warnings().some((line) => line.startsWith("openExternal: the platform refused")));
  expect(warnings().filter((line) => line.startsWith("openExternal: refused"))).toHaveLength(7);
  expect(warnings().find((line) => line.startsWith("openExternal: the platform refused"))).toBe("openExternal: the platform refused to open an address (ERR_ACCESS_DENIED)");
  expect(warnings().join("\n")).not.toMatch(/denied\.test|secret|password/);
});
