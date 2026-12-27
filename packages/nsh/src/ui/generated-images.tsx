import { signal, View } from "nsh";
import { generatedImageDestination } from "@/components/chat/message/parts/generatedImageDestination";
import type { ToolPopupContent } from "@/components/chat/message/types";
import type { ToolPart } from "@/lib/opencode/model";

import { ToolbarTooltipButton } from "./action-toolbar/action-toolbar";
import { MarkdownContent, type MarkdownContentProps } from "./markdown-renderer";
import { toast } from "./toast";
import { ToolOutputDialog, type ToolOutputDialogProps } from "./tool-output-dialog";
import { t } from "../lib/i18n";

export type GeneratedImagesSupport = {
  downloadImage?: (request: { path: string; directory: string; sessionId: string; messageId: string }) => Promise<void>;
  downloadShown?: ToolOutputDialogProps["downloadImage"];
  mediaReaders?: MarkdownContentProps["mediaReaders"];
};

export type GeneratedImagesProps = GeneratedImagesSupport & {
  marginClass?: string;
  part: ToolPart;
  paths: readonly string[];
  onShowPopup?: (content: ToolPopupContent) => void;
  directory?: string;
  isMobile?: boolean;
  testID?: string;
};

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

function GeneratedImage(props: {
  part: ToolPart;
  path: string;
  directory: string;
  onShowPopup: (content: ToolPopupContent) => void;
  downloadImage?: GeneratedImagesProps["downloadImage"];
  mediaReaders?: GeneratedImagesProps["mediaReaders"];
  testID?: string;
}) {
  const download = async () => {
    try {
      if (!props.downloadImage) throw new Error("no download");
      await props.downloadImage({ path: props.path, directory: props.directory, sessionId: props.part.sessionID, messageId: props.part.messageID });
    } catch {
      toast.error(t("chat.image.downloadFailed"));
    }
  };
  return (
    <View testID={props.testID} class="group">
      <View
        testID={part(props.testID, "toolbar")}
        class="h-6 flex-row items-center justify-end opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-has-focus-visible:opacity-100 pointer-coarse:opacity-100"
      >
        <ToolbarTooltipButton
          id={part(props.testID, "download") ?? "download"}
          label={t("chat.image.download")}
          icon="download"
          onSelect={() => void download()}
        />
      </View>
      <MarkdownContent
        content={generatedImageDestination(props.path)}
        mediaMode="assistant"
        directory={props.directory}
        settled
        sessionId={props.part.sessionID}
        messageId={props.part.messageID}
        onShowPopup={props.onShowPopup}
        enableFileReferences={false}
        mediaReaders={props.mediaReaders}
      />
    </View>
  );
}

export function GeneratedImages(props: GeneratedImagesProps) {
  const popup = signal<ToolPopupContent>({ open: false, title: "", content: "" });
  const directory = () => props.directory ?? "";
  const showPopup = (content: ToolPopupContent) => popup.set(content);
  return (
    <View testID={props.testID} class={props.paths.length > 0 ? props.marginClass ?? "my-2" : "mt-2"}>
      {props.paths.map((path, index) => (
        <GeneratedImage
          testID={part(props.testID, `image-${index}`)}
          part={props.part}
          path={path}
          directory={directory()}
          onShowPopup={props.onShowPopup ?? showPopup}
          downloadImage={props.downloadImage}
          mediaReaders={props.mediaReaders}
        />
      ))}
      {!props.onShowPopup && popup().open ? (
        <ToolOutputDialog downloadImage={props.downloadShown} popup={popup()} onOpenChange={(open: boolean) => popup.set({ ...popup(), open })} isMobile={props.isMobile === true} />
      ) : null}
    </View>
  );
}
