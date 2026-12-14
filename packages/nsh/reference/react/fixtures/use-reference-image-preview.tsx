import * as React from "react";

import { useReferenceImagePreview } from "@/components/references/useReferenceImagePreview";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { brokenReferencePicture, referencePreviewImageId, referencePreviewState } from "../../../src/ui/use-reference-image-preview.states";
import blue from "../../../units/use-reference-image-preview/blue.svg?url";
import green from "../../../units/use-reference-image-preview/green.svg?url";

const sources = { blue, green, broken: brokenReferencePicture };

function PreviewFixture({ state }: { state: ReturnType<typeof referencePreviewState> }) {
  const { locale, setLocale } = useI18n();
  const preview = useReferenceImagePreview();
  const article = React.useRef<HTMLElement>(null);
  const [overlay, setOverlay] = React.useState<HTMLDivElement | null>(null);
  const [imagesReady, setImagesReady] = React.useState(false);
  const [viewerReady, setViewerReady] = React.useState(false);
  const [initialViewerShown, setInitialViewerShown] = React.useState(false);
  const [underlayOpen, setUnderlayOpen] = React.useState(true);
  const [requestedPicture, setRequestedPicture] = React.useState(false);
  const [loadedPicture, setLoadedPicture] = React.useState(false);

  React.useEffect(() => {
    if (locale !== state.locale) void setLocale(state.locale);
  }, [locale, setLocale, state.locale]);

  React.useEffect(() => {
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape") setUnderlayOpen(false);
    };
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, []);

  React.useEffect(() => {
    if (!overlay || !article.current || locale !== state.locale) return;
    const images = [...article.current.querySelectorAll("img[src]")];
    let active = true;
    void Promise.all(images.map((image) => image.decode().catch(() => undefined))).then(() => {
      if (!active) return;
      setImagesReady(true);
      if (state.initialImage) images.find((image) => image.dataset.picture === state.initialImage)?.click();
    });
    return () => { active = false; };
  }, [locale, overlay, state]);

  React.useLayoutEffect(() => {
    if (!overlay) return;
    const update = () => {
      const viewer = overlay.querySelector(":scope > .fixed.inset-0");
      const visible = Boolean(viewer?.querySelector(":scope > .oc-glass-backdrop.opacity-100"));
      setViewerReady(visible);
      if (visible) setInitialViewerShown(true);
    };
    const observer = new MutationObserver(update);
    observer.observe(overlay, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    update();
    return () => observer.disconnect();
  }, [overlay]);

  const fixtureReady = imagesReady && (!state.initialImage || initialViewerShown);

  return (
    <div ref={setOverlay} dir={state.direction} className="relative h-screen w-screen">
      <OverlayContainerContext.Provider value={overlay}>
        {underlayOpen ? (
          <article
            ref={article}
            data-testid={fixtureReady ? referencePreviewImageId("frame") : undefined}
            className="flex flex-col items-start gap-2 p-4"
            style={{ width: state.width }}
            onClick={preview.onClick}
          >
            {state.pictures.map((picture) => {
              const complete = picture.complete || loadedPicture;
              const id = fixtureReady ? referencePreviewImageId(picture.name) : undefined;
              const image = (
                <img
                  data-testid={picture.linked ? undefined : id}
                  data-picture={picture.name}
                  aria-hidden={picture.ariaHidden}
                  className={`block w-16 h-8${picture.source === "broken" || !complete ? " opacity-0" : ""}`}
                  src={picture.complete || requestedPicture ? sources[picture.source] : undefined}
                  srcSet={(picture.complete || requestedPicture) && picture.responsiveSource ? `${sources[picture.responsiveSource]} 1x` : undefined}
                  onLoad={picture.complete ? undefined : () => setLoadedPicture(true)}
                  alt={picture.alt}
                />
              );
              return (
                <div key={picture.name} data-markdown-content={picture.inMarkdown ? "" : undefined}>
                  {picture.linked ? (
                    <a className="block" data-testid={id} href="#reference-image-link">{image}</a>
                  ) : image}
                </div>
              );
            })}
            {state.id === "pending" ? (
              <Button data-testid={referencePreviewImageId("load-picture")} onClick={() => setRequestedPicture(true)}>Finish picture load</Button>
            ) : null}
            {state.id === "pending" && loadedPicture ? <span data-testid={referencePreviewImageId("picture-loaded")} /> : null}
          </article>
        ) : null}
        {preview.viewer}
        {viewerReady ? (
          <div data-testid={referencePreviewImageId("viewer-ready")} className="pointer-events-none absolute top-0 inset-s-0 size-px" />
        ) : null}
      </OverlayContainerContext.Provider>
    </div>
  );
}

export function ReferenceImagePreviewFixture() {
  const params = new URLSearchParams(location.search);
  const state = referencePreviewState(params.get("state") ?? (location.hash.slice(1) || params.get("unit")));
  const [ready, setReady] = React.useState(!state.isMobile);
  React.useLayoutEffect(() => {
    if (!state.isMobile) return;
    const previous = window.__OPENCHAMBER_SURFACE__;
    window.__OPENCHAMBER_SURFACE__ = "mobile";
    setReady(true);
    return () => { window.__OPENCHAMBER_SURFACE__ = previous; };
  }, [state.isMobile]);
  return ready ? <I18nProvider><PreviewFixture state={state} /></I18nProvider> : null;
}
