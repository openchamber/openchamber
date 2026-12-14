import { useState } from "react";

import { ContentState } from "@/components/ui/content-state";
import { Icon } from "@/components/icon/Icon";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ImageArtifact, ImageFullscreenButton } from "@/components/views/files/previews/ImageArtifact";
import { renderFileImageFullscreen } from "@/components/views/files/view/renderFileImageFullscreen";
import { useI18n } from "@/lib/i18n";
import { registerCloseTabTarget } from "@/lib/closeTabTarget";

import { imageFullscreenPreview, imageFullscreenState } from "../../../src/ui/render-file-image-fullscreen.states";
import { LogoProviders } from "./openchamber-logo";
import { PortalsInFixture } from "./portals";
import { Tag, Tagger } from "./tag";

function tagParts() {
  const dialog = document.querySelector("[data-image-fullscreen]");
  dialog?.setAttribute("data-testid", "image-fullscreen");
  dialog?.querySelector('[data-image-fullscreen-toggle="exit"]')?.setAttribute("data-testid", dialog.querySelector('[data-testid="image-fullscreen-ready"]') ? "image-fullscreen-ready-fullscreen" : "image-fullscreen-exit");
}

function FullscreenCase() {
  const { t } = useI18n();
  const state = imageFullscreenState(new URLSearchParams(location.search).get("state") ?? location.hash.slice(1));
  const [open, setOpen] = useState(state.open ?? true);
  return (
    <div
      dir={state.direction ?? "ltr"}
      style={{ width: state.width, height: "100%" }}
      onKeyDownCapture={(event) => {
        if (!open || !(event.metaKey || event.ctrlKey) || event.key !== "w") return;
        event.preventDefault();
        window.dispatchEvent(new Event("openchamber:close-tab"));
      }}
    >
      <Tag id="image-fullscreen-enter"><ImageFullscreenButton active={false} toggle={() => setOpen(true)} /></Tag>
      {renderFileImageFullscreen({
        artifacts: {
          renderImageArtifact: (file, chrome) => <Tag id="image-fullscreen-ready"><ImageArtifact src={imageFullscreenPreview} name={file.name} sizeBytes={68} {...chrome} /></Tag>,
          renderFileErrorState: (file) => <Tag id="image-fullscreen-error"><ContentState icon={<Icon name="error-warning" className="size-10 text-[color:var(--status-error)]" />} title={t("filesView.artifact.state.readFailed", { name: file.name })} description={state.error} /></Tag>,
        },
        fileDocument: { fileLoading: state.loading ?? false, fileError: state.error ?? null },
        imageFullscreen: { open, setOpen, closeTabTarget: (node) => node ? registerCloseTabTarget(() => setOpen(false), { current: node }, 1) : undefined },
        tabs: { selectedFile: state.file },
        t,
      })}
    </div>
  );
}

export function RenderFileImageFullscreenFixture() {
  return (
    <LogoProviders>
      <TooltipProvider>
        <Tagger apply={tagParts} />
        <PortalsInFixture />
        <FullscreenCase />
      </TooltipProvider>
    </LogoProviders>
  );
}
