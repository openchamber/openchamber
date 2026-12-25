import { computed, mount, signal, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { FileMarkdownPreview } from "../../src/ui/render-file-markdown-preview";
import { Toaster } from "../../src/ui/sonner";
import { toast } from "../../src/ui/toast";

const filler = (name: string) => Array.from({ length: 30 }, (_, index) => `${name} paragraph ${index + 1}.`).join("\n\n");
const FRONTMATTER = ["---", "title: Plan", "tags: [docs, plan]", "steps:", ...Array.from({ length: 40 }, (_, index) => `  - run: step ${index + 1}`), "note: starts here", "---", ""].join("\n");
const CONTENT = [
  "# Setup guide", "", "The [relay](https://relay.example/relay) starts first, then `relay run`.", "",
  filler("Intro"), "", "## Setup **guide** again", "", filler("Middle"), "",
  "| Part | Note |", "| --- | --- |", "| Relay | last match |", "", filler("End"),
].join("\n");

function MarkdownFindApp() {
  const findOpen = signal(false);
  const outlineOpen = signal(false);
  const nonce = signal(0);
  const focusWithin = signal(false);
  const content = signal(CONTENT);
  const withFrontmatter = signal(false);
  const markdownPreview = computed(() => ({
    focusMdPreviewContainer: () => undefined,
    focusedWithin: focusWithin(),
    mdPreviewFocusProps: { onFocusIn: () => focusWithin.set(true), onFocusOut: () => focusWithin.set(false) },
    mdPreviewFindFocusNonce: nonce(),
    mdPreviewFindOpen: findOpen(),
    mdPreviewOutlineOpen: outlineOpen(),
    setMdPreviewFindOpen: (open: boolean) => findOpen.set(open),
    setMdPreviewOutlineOpen: (open: boolean) => outlineOpen.set(open),
  }));
  return (
    <View class="flex-1">
      <View class="h-10 flex-row gap-2">
        <Button testID="find" label="Find" onPress={() => { findOpen.set(true); nonce.set(nonce() + 1); }} />
        <Button testID="outline" label="Outline" onPress={() => outlineOpen.set(true)} />
        <Button testID="notify" label="Notify" onPress={() => { toast.info("Update available", { duration: Infinity }); }} />
        <Button testID="frontmatter" label="Frontmatter" onPress={() => withFrontmatter.set(true)} />
        <Button testID="append" label="Append" onPress={() => content.set(`${content()}\n\nOne more relay.`)} />
      </View>
      <View style={{ height: 400, width: 600 }}>
        <FileMarkdownPreview args={() => ({
          testID: "preview",
          fileComments: { markdownPreviewRef: { current: null } },
          fileDocument: { fileContent: withFrontmatter() ? `${FRONTMATTER}${content()}` : content(), filePositionKey: "guide" },
          fileEditorExtensions: { previewFontStyle: {} },
          filePreviewRendering: { markdownDocumentAssets: () => undefined, setMainMarkdownScroller: () => undefined },
          markdownPreview: markdownPreview(),
          tabs: { selectedFile: { path: "/repo/GUIDE.md" } },
          t,
        })} />
      </View>
      <Toaster />
    </View>
  );
}

mount(MarkdownFindApp);
