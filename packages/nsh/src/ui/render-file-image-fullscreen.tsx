import { computed, effect, keymap, safeAreaInsets, View } from "nsh";
import type { JSX, ViewRef } from "nsh";
import { Dialog } from "nsh/base";
import type { FileNode } from "@/components/views/files/view/fileViewTypes";

import { registerCloseTab } from "../host/close-tab-place";
import { t } from "../lib/i18n";
import { ArtifactMetaBar } from "./artifact-meta-bar";
import { ContentLoadingState } from "./content-state";
import { ImageFullscreenButton } from "./image-artifact";

const BAR_CLASS = "min-h-14 ps-3 pe-3";

type ImageChrome = {
  fullscreen: { active: boolean; toggle: () => void };
  lead: string;
  barClassName: string;
};

export type FileImageFullscreenArgs = {
  artifacts: {
    renderFileErrorState: (file: FileNode) => JSX.Element;
    renderImageArtifact: (file: FileNode, chrome: ImageChrome) => JSX.Element;
  };
  fileDocument: { fileError: string | null; fileLoading: boolean };
  imageFullscreen: {
    open: boolean;
    setOpen: (open: boolean) => void;
    dockedToggle?: () => ViewRef | null;
  };
  tabs: { selectedFile: FileNode | null };
  t: typeof t;
  barClass?: string;
  closeTabShortcut?: string;
  testID?: string;
};

export function renderFileImageFullscreen(args: FileImageFullscreenArgs) {
  return <FileImageFullscreen args={args} />;
}

function FileImageFullscreen({ args }: { args: FileImageFullscreenArgs }) {
  const insets = safeAreaInsets();
  const close = () => args.imageFullscreen.setOpen(false);
  const exit = { active: true, toggle: close };
  const bar = () => args.barClass ?? BAR_CLASS;
  const file = () => args.tabs.selectedFile;
  const open = computed(() => args.imageFullscreen.open);
  effect(() => {
    if (!open()) return;
    const unbind = keymap.bind(args.closeTabShortcut ?? "mod+w", close, { when: "always" });
    const release = registerCloseTab(close, 1);
    return () => {
      unbind();
      release();
    };
  });

  return (
    <Dialog
      testID={args.testID}
      open={open()}
      onOpenChange={({ open }) => { if (!open) close(); }}
      onClose={() => args.imageFullscreen.dockedToggle?.()?.focus()}
      role="dialog"
      accessibilityLabel={file()?.name ?? args.t("filesView.editor.fullscreen")}
      animation="fade"
      backdropClass="rounded-none bg-settings-backdrop"
      class="h-full w-full"
    >
      <View
        testID={args.testID ? `${args.testID}-surface` : undefined}
        class="h-full min-h-0 bg-background text-foreground"
        style={{ paddingLeft: insets().left, paddingRight: insets().right }}
      >
        {() => {
          const selected = file();
          const part = (name: string) => args.testID ? `${args.testID}-${name}` : undefined;
          if (selected && !args.fileDocument.fileLoading && !args.fileDocument.fileError) {
            return args.artifacts.renderImageArtifact(selected, { fullscreen: exit, lead: selected.name, barClassName: bar() });
          }
          return (
            <>
              <ArtifactMetaBar testID={part("bar")} items={[]} lead={selected?.name} class={bar()} actions={<ImageFullscreenButton {...exit} testID={part("exit")} />} />
              <View class="min-h-0 flex-1">
                {!selected ? null : args.fileDocument.fileError ? args.artifacts.renderFileErrorState(selected) : <ContentLoadingState testID={part("loading")} label={args.t("filesView.artifact.state.loading")} />}
              </View>
            </>
          );
        }}
      </View>
    </Dialog>
  );
}
