import { useLayoutEffect } from "react";

import { FontArtifact } from "@/components/views/files/previews/FontArtifact";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as german } from "@/lib/i18n/messages/de";

import fontUrl from "../../../units/font-artifact/LiberationSans-Regular.ttf?url";
import {
  fontArtifactFixtureLocale,
  fontArtifactInvalidSrc,
  fontArtifactPendingSrc,
  fontArtifactStates,
} from "../../../src/ui/font-artifact.states";
import { Tag, Tagger } from "./tag";

const sources = { valid: fontUrl, invalid: fontArtifactInvalidSrc, pending: fontArtifactPendingSrc };

function tag(root: HTMLElement) {
  for (const { id, source, props } of fontArtifactStates) {
    const preview = root.querySelector(`[data-testid="${id}"]`);
    if (props.name || props.sizeBytes !== null) {
      preview?.firstElementChild?.setAttribute("data-testid", `${id}-meta`);
    }
    const loading = preview?.querySelector('[role="status"]');
    if (loading) {
      loading.setAttribute("data-testid", `${id}-loading`);
      loading.querySelector("[data-spinner]")?.setAttribute("data-testid", `${id}-loading-spinner`);
      loading.querySelector(":scope > span")?.setAttribute("data-testid", `${id}-loading-label`);
    }
    if (source === "invalid" && !loading) {
      const failed = preview?.lastElementChild;
      const copy = failed?.children[1];
      failed?.setAttribute("data-testid", `${id}-failed`);
      copy?.children[0]?.setAttribute("data-testid", `${id}-failed-title`);
      copy?.children[1]?.setAttribute("data-testid", `${id}-failed-description`);
    }
    const scroll = preview?.querySelector(".overlay-scrollbar-target");
    if (!scroll) continue;

    scroll.parentElement?.setAttribute("data-testid", `${id}-scroll-frame`);
    scroll.setAttribute("data-testid", `${id}-scroll`);
    const specimen = scroll.firstElementChild;
    for (const row of Array.from(specimen?.children ?? []).slice(0, -1)) {
      const size = row.firstElementChild?.textContent;
      row.setAttribute("data-testid", `${id}-sample-${size}`);
      row.children[0]?.setAttribute("data-testid", `${id}-size-${size}`);
      row.children[1]?.setAttribute("data-testid", `${id}-text-${size}`);
    }
    const glyphs = specimen?.lastElementChild;
    glyphs?.setAttribute("data-testid", `${id}-glyphs`);
    Array.from(glyphs?.children ?? []).forEach((row, index) => {
      row.setAttribute("data-testid", `${id}-glyph-${index}`);
    });
  }
}

export function FontArtifactFixture() {
  useLayoutEffect(() => {
    const originalFontFace = globalThis.FontFace;
    const { locale, dictionary } = useI18nStore.getState();
    useI18nStore.setState({ locale: fontArtifactFixtureLocale, dictionary: german });
    globalThis.FontFace = class extends originalFontFace {
      private readonly pending: boolean;

      constructor(family: string, source: string | BufferSource, descriptors?: FontFaceDescriptors) {
        super(family, source, descriptors);
        this.pending = source === `url("${fontArtifactPendingSrc}")`;
      }

      override load() {
        return this.pending ? new Promise<FontFace>(() => {}) : super.load();
      }
    };
    return () => {
      globalThis.FontFace = originalFontFace;
      useI18nStore.setState({ locale, dictionary });
    };
  }, []);

  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: 12, padding: 16, width: 1232 }}>
        {fontArtifactStates.map(({ id, width, height, direction, source, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, height, flexShrink: 0 }}>
            <Tag id={id}>
              <FontArtifact {...props} src={sources[source]} />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
