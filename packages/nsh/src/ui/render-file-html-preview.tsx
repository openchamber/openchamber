import { Text, View, WebView } from "nsh";
import type { WebViewRef } from "nsh";

import { t as translate } from "../lib/i18n";
import { ownHostOnly } from "./webview-hosts";

export type FileHtmlPreviewState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; kind: "url"; url: string; pageKey: string }
  | { status: "ready"; kind: "document"; html: string; pageKey: string }
  | { status: "error"; message: string };

export type FileHtmlPreviewAssets = {
  annotateWhenLoadedRef: { current: string | null };
  htmlPreview: FileHtmlPreviewState;
  htmlPreviewAnnotation: { isAnnotating: boolean; toggle: () => void };
  htmlPreviewFrameRef: (node: WebViewRef) => void;
};

export type RenderFileHtmlPreviewArgs = {
  fileAssets: FileHtmlPreviewAssets;
  fileDocument: { fileContent: string };
  tabs: { selectedFile: { path: string } | null };
  runtime: { isVSCode: boolean };
  t: typeof translate;
  vscodeDocument?: (page: string, basePath: string) => string;
  testID?: string;
};

export function renderFileHtmlPreview(args: RenderFileHtmlPreviewArgs) {
  const { annotateWhenLoadedRef, htmlPreview, htmlPreviewAnnotation, htmlPreviewFrameRef } = args.fileAssets;
  const { selectedFile } = args.tabs;
  if (!selectedFile) return null;
  if (!args.runtime.isVSCode && htmlPreview.status === "loading") {
    return (
      <View testID={args.testID} class="h-full items-center justify-center">
        <Text class="text-[13.5px] leading-[20px] text-muted-foreground">{args.t("common.loading")}</Text>
      </View>
    );
  }
  if (!args.runtime.isVSCode && htmlPreview.status === "error") {
    return (
      <View testID={args.testID} class="p-3">
        <Text class="text-[16px] leading-[24px] text-destructive">{htmlPreview.message}</Text>
      </View>
    );
  }
  const vscodeHtml = () => {
    const basePath = selectedFile.path.substring(0, selectedFile.path.lastIndexOf("/") + 1);
    return args.vscodeDocument?.(args.fileDocument.fileContent, basePath) ?? args.fileDocument.fileContent;
  };
  const html = args.runtime.isVSCode ? vscodeHtml() : htmlPreview.status === "ready" && htmlPreview.kind === "document" ? htmlPreview.html : undefined;
  const src = !args.runtime.isVSCode && htmlPreview.status === "ready" && htmlPreview.kind === "url" ? htmlPreview.url : undefined;
  return (
    <View testID={args.testID} class="h-full overflow-hidden">
      <WebView
        ref={htmlPreviewFrameRef}
        testID={args.testID ? `${args.testID}-page` : undefined}
        accessibilityLabel={args.t("filesView.editor.htmlPreviewTitle")}
        src={src}
        html={html}
        allowNavigation={ownHostOnly(src)}
        javaScriptEnabled
        onLoad={() => {
          if (annotateWhenLoadedRef.current !== selectedFile.path) return;
          annotateWhenLoadedRef.current = null;
          if (!htmlPreviewAnnotation.isAnnotating) htmlPreviewAnnotation.toggle();
        }}
        class="h-full w-full"
      />
    </View>
  );
}
