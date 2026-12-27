import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { followInterfaceScale } from "../../src/app/interface-scale";
import { t } from "../../src/lib/i18n";
import { FileMarkdownPreview } from "../../src/ui/render-file-markdown-preview";

const CONTENT = "# Title\n\nBody text\n\n## Part\n\n| Head |\n| --- |\n| Cell |\n\nWords<sup>upper</sup> and<sub>lower</sub> with <small>smalltext</small> and <kbd>keycap</kbd> noted[^1]\n\n# Large<sup>raised</sup>\n\n[^1]: Notetext\n\n```text\nfirst\nsecond\n```\n";
const editor = signal(12);
followInterfaceScale();

mount(() => (
  <View class="h-[600px] w-[800px]">
    <Text testID="interface-150" onPress={() => useUIStore.getState().setFontSize(150)}>larger interface</Text>
    <Text testID="editor-18" onPress={() => editor.set(18)}>larger editor</Text>
    <Text testID="outside" class="text-[14px]">outside</Text>
    <View class="h-[500px]">
      <FileMarkdownPreview args={() => ({
        testID: "preview",
        fileComments: { markdownPreviewRef: { current: null } },
        fileDocument: { fileContent: CONTENT, filePositionKey: "guide" },
        fileEditorExtensions: { previewFontStyle: { fontSize: editor() + 2 } },
        filePreviewRendering: { markdownDocumentAssets: () => undefined, setMainMarkdownScroller: () => undefined },
        markdownPreview: {
          focusMdPreviewContainer: () => undefined, mdPreviewFindFocusNonce: 0, mdPreviewFindOpen: false, mdPreviewOutlineOpen: false,
          setMdPreviewFindOpen: () => undefined, setMdPreviewOutlineOpen: () => undefined,
        },
        tabs: { selectedFile: { path: "/repo/GUIDE.md" } },
        t,
      })} />
    </View>
  </View>
));
