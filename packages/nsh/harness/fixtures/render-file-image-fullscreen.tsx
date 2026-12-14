import { host, signal, View } from "nsh";
import type { ViewRef } from "nsh";

import { t } from "../../src/lib/i18n";
import { ContentState } from "../../src/ui/content-state";
import { Icon } from "../../src/ui/icon";
import { ImageArtifact } from "../../src/ui/image-artifact";
import { renderFileImageFullscreen } from "../../src/ui/render-file-image-fullscreen";
import { imageFullscreenPreview, imageFullscreenState } from "../../src/ui/render-file-image-fullscreen.states";
import { probe } from "../probe";

export function RenderFileImageFullscreenFixture() {
  const state = imageFullscreenState(String(host.params.state ?? ""));
  const open = signal(state.open ?? true);
  let dock: ViewRef | null = null;
  const setOpen = (next: boolean) => {
    probe(`fullscreen:${String(next)}`)();
    open.set(next);
  };
  const dialog = renderFileImageFullscreen({
    testID: "image-fullscreen",
    artifacts: {
      renderImageArtifact: (file, chrome) => <ImageArtifact src={imageFullscreenPreview} name={file.name} sizeBytes={68} testID="image-fullscreen-ready" {...chrome} />,
      renderFileErrorState: (file) => <ContentState testID="image-fullscreen-error" icon={<Icon name="error-warning" class="size-10 text-status-error" />} title={t("filesView.artifact.state.readFailed", { name: file.name })} description={state.error} />,
    },
    fileDocument: { fileLoading: state.loading ?? false, fileError: state.error ?? null },
    imageFullscreen: { get open() { return open(); }, setOpen, dockedToggle: () => dock },
    tabs: { selectedFile: state.file },
    t,
  });
  return (
    <View testID="fixture" class="h-full w-full" style={{ direction: state.direction ?? "ltr", maxWidth: state.width }}>
      <View testID="image-fullscreen-enter" ref={(value) => { dock = value; }} role="button" accessibilityLabel={t("filesView.editor.fullscreen")} class="size-8 items-center justify-center" onPress={() => setOpen(true)}>
        <Icon name="fullscreen" class="size-3.5" />
      </View>
      {dialog}
    </View>
  );
}
