import type { ViewRef } from "nsh";
import { assistantTextSegments } from "@/lib/messages/messageText";
import type { Part } from "@/lib/opencode/model";

import { t } from "../../../../../lib/i18n";
import { toast } from "../../../../../ui/toast";

type ImageSource =
  | { kind: "view"; view: ViewRef }
  | { kind: "markdown"; segments: string[] };

export type AssistantImageExport = (input: {
  source: ImageSource;
  width: number;
  fileName: string;
}) => Promise<"saved" | "cancelled">;

type AssistantImageInput = {
  messageId: string;
  messageContentRef: { readonly current: ViewRef | null };
  messageTextContentRef: { readonly current: ViewRef | null };
  assistantTextParts: Part[];
  earlierAssistantText: readonly string[] | null | undefined;
};

type ImageShareOptions = {
  sliced: boolean;
  saveImage: AssistantImageExport;
};

export function useAssistantImageShare(input: AssistantImageInput, options: ImageShareOptions) {
  return assistantImageActions(input, options);
}

export function assistantImageActions(input: AssistantImageInput, { saveImage, sliced }: ImageShareOptions) {
  const save = async (segments: string[], requestedView?: ViewRef | null) => {
    const content = input.messageContentRef.current;
    const view = requestedView ?? input.messageTextContentRef.current ?? content;
    const source: ImageSource | null = segments.length
      ? { kind: "markdown", segments }
      : view && { kind: "view", view };
    if (!source) return;

    try {
      const measured = await (content ?? (source.kind === "view" ? source.view : null))?.measure();
      const width = Math.max(0, Math.round(measured?.bounds.size.width ?? 0));
      const result = await saveImage({ source, width, fileName: `message-${input.messageId}.png` });
      if (result === "saved") toast.success(t("chat.messageBody.toast.imageSaved"));
    } catch {
      toast.error(t("chat.messageBody.toast.generateImageFailed"));
    }
  };

  return {
    shareTurnAsImage: (requestedView?: ViewRef | null) => save([
      ...(input.earlierAssistantText ?? []),
      ...assistantTextSegments(input.assistantTextParts),
    ], requestedView),
    shareShownMessageAsImage: (requestedView?: ViewRef | null) => save(
      sliced ? assistantTextSegments(input.assistantTextParts) : [],
      requestedView,
    ),
  };
}
