import { Storage, Text, View, mount } from "nsh";

import "../../src/host/install";

import { copyMarkdownToClipboard } from "@/lib/clipboard";

import { openExternal } from "../../src/host/open";

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

async function step(name: string, run: () => Promise<string>) {
  const result = await run().catch((error: Error) => `error ${error.name}: ${error.message}`);
  await Storage.setItem(name, result);
}

async function exercise() {
  const warnings: string[] = [];
  console.warn = (...args: string[]) => {
    warnings.push(args.join(" "));
    void Storage.setItem("warnings", JSON.stringify(warnings));
  };

  await step("image", async () => {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": new Blob([new Uint8Array(PNG)], { type: "image/png" }) })]);
    return "written";
  });
  await step("imageRefused", async () => {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": new Blob([new Uint8Array([1])], { type: "image/png" }) })]);
    return "written";
  });
  await step("unsupported", async () => {
    await navigator.clipboard.write([new ClipboardItem({ "application/pdf": new Blob(["%PDF"]) })]);
    return "written";
  });
  await step("markdown", async () => JSON.stringify(await copyMarkdownToClipboard("**bold**", "<b>bold</b>")));
  await step("markdownPlain", async () => JSON.stringify(await copyMarkdownToClipboard("**bold**", "<b>bold</b>", { plainText: "bold" })));

  await step("open", async () => {
    const results = [
      openExternal("https://example.test/docs?q=1", "_blank", "noopener,noreferrer"),
      openExternal("mailto:team@example.test?subject=Hi"),
      openExternal("http://denied.test/"),
      openExternal("javascript:alert(1)"),
      openExternal("file:///etc/passwd"),
      openExternal("vscode://file/x"),
      openExternal("mailto:a@example.test?x-evil=1"),
      openExternal("not a url"),
      openExternal(""),
      openExternal("openchamber://connect?s=secret"),
    ];
    return JSON.stringify(results);
  });
  await Storage.setItem("done", "yes");
}

function ClipboardOpenApp() {
  void exercise();
  return (
    <View testID="fixture">
      <Text>clipboard and open</Text>
    </View>
  );
}

mount(ClipboardOpenApp);
