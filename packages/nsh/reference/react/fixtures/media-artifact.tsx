import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { MediaArtifact } from "@/components/views/files/previews/MediaArtifact";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";

import { MEDIA_FIXTURE_LOCALE, MEDIA_FRAME_HEIGHT, mediaArtifactStates } from "../../../src/ui/media-artifact.states";
import type { MediaArtifactState } from "../../../src/ui/media-artifact.states";
import { Tag, Tagger } from "./tag";

const sources = {
  audio: new URL("../../../units/media-artifact/tone.wav", import.meta.url).href,
  video: new URL("../../../units/media-artifact/clip.webm", import.meta.url).href,
};
const damaged = "data:application/octet-stream;base64,AA==";

function MediaFrame({ state }: { state: MediaArtifactState }) {
  const { t } = useI18n();
  const { id, width, direction, stage, download, props } = state;
  const [src, setSrc] = useState(stage === "pending" ? "" : stage === "same-url" ? damaged : sources[props.kind]);
  return (
    <div
      data-testid={`${id}-frame`}
      dir={direction}
      style={{ width, height: MEDIA_FRAME_HEIGHT }}
      onLoadedMetadataCapture={() => {
        if (stage === "rejected-after-metadata" && src !== damaged) queueMicrotask(() => setSrc(damaged));
      }}
    >
      <Tag id={id}>
        <MediaArtifact
          {...props}
          src={src}
          renewSrc={async () => {
            if (stage === "rejected-after-metadata") throw new Error("renewal refused");
            return src;
          }}
          download={download ? (
            <Button data-testid={`${id}-download`} variant="outline" size="sm" disabled={download === "disabled"}>
              {t("filesView.editor.saveFile")}
            </Button>
          ) : undefined}
        />
      </Tag>
    </div>
  );
}

function tagMediaParts(root: HTMLElement) {
  for (const { id } of mediaArtifactStates) {
    const artifact = root.querySelector(`[data-testid="${id}"]`);
    const player = artifact?.querySelector("audio, video");
    const title = artifact?.querySelector(".typography-ui-header");
    artifact?.querySelector(".typography-meta")?.parentElement?.setAttribute("data-testid", `${id}-meta`);
    player?.setAttribute("data-testid", `${id}-player`);
    player?.parentElement?.setAttribute("data-testid", `${id}-body`);
    title?.setAttribute("data-testid", `${id}-failure-title`);
    title?.nextElementSibling?.setAttribute("data-testid", `${id}-failure-description`);
    title?.parentElement?.parentElement?.setAttribute("data-testid", `${id}-failure`);
  }
}

function MediaFrames() {
  const { locale } = useI18n();
  useEffect(() => { void useI18nStore.getState().setLocale(MEDIA_FIXTURE_LOCALE); }, []);
  if (locale !== MEDIA_FIXTURE_LOCALE) return null;
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 16 }} dir="ltr">
      {[0, 3, 6].map((start) => (
        <div key={start} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
          {mediaArtifactStates.slice(start, start + 3).map((state) => <MediaFrame key={state.id} state={state} />)}
        </div>
      ))}
      <Tagger apply={tagMediaParts} />
    </div>
  );
}

export function MediaArtifactFixture() {
  return <I18nProvider><MediaFrames /></I18nProvider>;
}
