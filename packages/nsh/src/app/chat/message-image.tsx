import { signal, untracked, View } from "nsh";
import type { JSX } from "nsh";

import { canCopyImageToClipboard, imageDeliveryToast, resolveImageExportTarget } from "@/components/chat/message/imageExportTarget";
import { useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore";
import { useRoutingStore } from "@/stores/useRoutingStore";
import { useUIStore } from "@/stores/useUIStore";

import { downloadBrowserFile } from "../../host/download";
import { canCopyPng, canDrawViewImage, copyPng, viewImage } from "../../host/view-image";
import { select, snapshot } from "../../state/bind";
import { withRegisteredFamilies } from "../../state/loaded-fonts";
import { appFontSources } from "../../state/theme-fonts";
import { loadMarkdownRenderer } from "../../ui/markdown-renderer";
import type { MessageSelectionImageToast } from "../../ui/message-selection-bar";

const PADDING = 24;
const VIEW_ID = "message-image-export";

const pngBlob = (dataUrl: string) =>
  new Blob([Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(",") + 1)), (char) => char.charCodeAt(0))], { type: "image/png" });

export function createMessageImage() {
  const drawing = signal<{ width: number; content: () => JSX.Element } | null>(null);
  const stored = select(useUIStore, (state) => state.imageExportTarget);
  const target = () => resolveImageExportTarget(stored(), canCopyImageToClipboard() && canCopyPng());
  let busy = false;

  const deliver = async (fileName: string, width: number, readContent: () => Promise<() => JSX.Element>): Promise<MessageSelectionImageToast | null> => {
    if (busy) return null;
    busy = true;
    const goal = untracked(target);
    try {
      const [content] = await Promise.all([readContent(), loadMarkdownRenderer()]);
      drawing.set({ width, content });
      const policy = snapshot(useEnterprisePolicyStore);
      const fontPolicy = { known: policy.status === "known", enterpriseMode: policy.enterpriseMode || snapshot(useRoutingStore).enterpriseMode };
      const image = pngBlob(await viewImage(VIEW_ID, withRegisteredFamilies(appFontSources(snapshot(useUIStore), fontPolicy))));
      const copied = goal !== "file" && await copyPng(image);
      const saved = goal !== "clipboard";
      if (saved) downloadBrowserFile(fileName, image);
      return imageDeliveryToast({ saved, copied, canceled: false, copyFailed: goal !== "file" && !copied });
    } catch (error) {
      console.error("Failed to generate image:", error);
      return { key: "chat.messageBody.toast.generateImageFailed", tone: "error" };
    } finally {
      busy = false;
      drawing.set(null);
    }
  };

  const view = () => {
    const picture = drawing();
    if (!picture) return null;
    return (
      <View class="absolute start-0 top-0 h-0 w-0 opacity-0" style={{ pointerEvents: "none" }} accessibilityElementsHidden>
        <View testID={VIEW_ID} class="absolute left-0 top-0 bg-background" style={{ width: picture.width + PADDING * 2, padding: PADDING }}>
          {picture.content()}
        </View>
      </View>
    );
  };

  return { available: canDrawViewImage, target, deliver, view };
}
