import { signal, untracked, View } from "nsh";

import { canCopyImageToClipboard, imageDeliveryToast, resolveImageExportTarget } from "@/components/chat/message/imageExportTarget";
import { fenceUiBlocks } from "@/components/chat/uiBlocks/taggedBlocks";
import { useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore";
import { useRoutingStore } from "@/stores/useRoutingStore";
import { useUIStore } from "@/stores/useUIStore";

import { MESSAGE_COLUMN_WIDTH } from "../../chat/Transcript";
import { downloadBrowserFile } from "../../host/download";
import { canCopyPng, canDrawViewImage, copyPng, drawnWidth, viewImage } from "../../host/view-image";
import { t, translate } from "../../lib/i18n";
import { select, snapshot } from "../../state/bind";
import { appFontSources } from "../../state/theme-fonts";
import { loadMarkdownRenderer, MarkdownContent } from "../../ui/markdown-renderer";
import { toast } from "../../ui/toast";
import type { ActionRow, ActionScope } from "./action-text";

const PADDING = 24;

const pngBlob = (dataUrl: string) =>
  new Blob([Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(",") + 1)), (char) => char.charCodeAt(0))], { type: "image/png" });

export function createAnswerImage(
  scope: () => ActionScope | null,
  readTexts: (scope: ActionScope, row: ActionRow, wholeTurn: boolean) => Promise<string[]>,
) {
  const drawing = signal<{ id: string; width: number; segments: readonly string[] } | null>(null);
  const stored = select(useUIStore, (state) => state.imageExportTarget);
  const target = () => resolveImageExportTarget(stored(), canCopyImageToClipboard() && canCopyPng());

  const share = async (row: ActionRow) => {
    const source = scope();
    if (!source || untracked(drawing)) return;
    const goal = untracked(target);
    const picture = { id: `message-image-export-${row.messageId}`, width: drawnWidth(`transcript-row-${row.key}`) ?? MESSAGE_COLUMN_WIDTH };
    drawing.set({ ...picture, segments: [] });
    try {
      const [segments] = await Promise.all([readTexts(source, row, true), loadMarkdownRenderer()]);
      if (segments.length === 0) throw new Error("The answer has no text");
      drawing.set({ ...picture, segments });
      const enterprise = snapshot(useEnterprisePolicyStore).enterpriseMode || snapshot(useRoutingStore).enterpriseMode;
      const image = pngBlob(await viewImage(picture.id, appFontSources(snapshot(useUIStore), enterprise)));
      const copied = goal !== "file" && await copyPng(image);
      const saved = goal !== "clipboard";
      if (saved) downloadBrowserFile(`message-${row.messageId}.png`, image);
      const outcome = imageDeliveryToast({ saved, copied, canceled: false, copyFailed: goal !== "file" && !copied });
      if (outcome) toast[outcome.tone](translate(outcome.key));
    } catch (error) {
      console.error("Failed to generate image:", error);
      toast.error(t("chat.messageBody.toast.generateImageFailed"));
    } finally {
      drawing.set(null);
    }
  };

  const view = () => {
    const picture = drawing();
    if (!picture?.segments.length) return null;
    return (
      <View class="absolute start-0 top-0 h-0 w-0 opacity-0" style={{ pointerEvents: "none" }} accessibilityElementsHidden>
        <View testID={picture.id} class="absolute left-0 top-0 bg-background" style={{ width: picture.width + PADDING * 2, padding: PADDING }}>
          <View class="gap-1 py-1">
            {picture.segments.map((text) => (
              <MarkdownContent content={fenceUiBlocks(text)} singleTilde={false} purpose="image" uiBlocks enableFileReferences={false} />
            ))}
          </View>
        </View>
      </View>
    );
  };

  const action = (row: () => ActionRow) => (canDrawViewImage ? { target: target(), share: () => share(untracked(row)) } : undefined);

  return { action, view };
}
