import { effect, host, Image, keymap, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { useReferenceImagePreview } from "../../src/ui/use-reference-image-preview";
import { brokenReferencePicture, referencePreviewImageId, referencePreviewState } from "../../src/ui/use-reference-image-preview.states";
import blue from "../../units/use-reference-image-preview/blue.svg";
import green from "../../units/use-reference-image-preview/green.svg";
import { probe } from "../probe";

const sources = { blue: blue.url, green: green.url, broken: brokenReferencePicture };

export function ReferenceImagePreviewFixture() {
  const state = referencePreviewState(String(host.params.state ?? host.params.unit ?? ""));
  const pictureLoaded = signal(false);
  const scope = () => state.pictures.map((image) => ({
    ...image, src: sources[image.source],
    currentSrc: image.responsiveSource ? sources[image.responsiveSource] : undefined,
    complete: image.complete || pictureLoaded(),
    naturalWidth: pictureLoaded() ? 64 : image.naturalWidth,
  }));
  const underlayOpen = signal(true);
  const ready = signal(state.locale === "en");
  effect(() => {
    if (underlayOpen()) {
      return keymap.bind("escape", () => {
        probe("reference-dismissed")();
        underlayOpen.set(false);
      });
    }
  });
  const preview = useReferenceImagePreview({ isMobile: state.isMobile });
  const openInitial = () => {
    const images = scope();
    const initial = images.find((image) => image.name === state.initialImage);
    if (initial) preview.onClick(initial, images);
  };
  if (state.locale === "en") {
    openInitial();
  } else {
    void showLocale(state.locale).then(() => {
      openInitial();
      ready.set(true);
    });
  }

  return (
    <View testID="fixture" class="relative w-full h-full bg-background text-foreground" style={{ direction: state.direction }}>
      {ready() && underlayOpen() ? (
        <View testID={referencePreviewImageId("frame")} class="items-start gap-2 p-4" style={{ width: state.width }}>
          {(() => {
            const images = scope();
            return images.map((image) => (
            <View
              testID={referencePreviewImageId(image.name)}
              class="w-16 h-8"
              role={image.linked ? "link" : "image"}
              accessibilityLabel={image.alt}
              accessibilityElementsHidden={image.ariaHidden}
              focusable={image.linked === true}
              onPress={image.linked
                ? probe("reference-link")
                : image.inMarkdown && !image.ariaHidden
                  ? () => {
                    if (preview.onClick(image, images)) probe(`open:${image.name}`)();
                  }
                  : undefined}
            >
              {image.complete && image.source !== "broken" ? (
                <Image src={image.currentSrc ?? image.src} accessibilityElementsHidden class="size-full" fadeDuration={0} />
              ) : null}
            </View>
            ));
          })()}
          {state.id === "pending" ? <Button testID={referencePreviewImageId("load-picture")} label="Finish picture load" onPress={() => pictureLoaded.set(true)} /> : null}
          {state.id === "pending" && pictureLoaded() ? <View testID={referencePreviewImageId("picture-loaded")} class="absolute top-0 inset-s-0 size-px" /> : null}
        </View>
      ) : null}
      {preview.viewer()}
      {preview.isOpen() ? (
        <View testID={referencePreviewImageId("viewer-ready")} class="pointer-events-none absolute top-0 inset-s-0 size-px" />
      ) : null}
    </View>
  );
}
