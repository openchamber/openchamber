import { cleanup, signal, Text, Video, View } from "nsh";
import type { JSX, VideoRef } from "nsh";

import { formatArtifactDimensions, formatArtifactDuration, formatArtifactSize } from "@/components/views/files/previews/artifactMeta";

import { t } from "../lib/i18n";
import { ArtifactMetaBar } from "./artifact-meta-bar";
import { ContentState } from "./content-state";
import { FileTypeIcon } from "./file-type-icon";

type Dimensions = { width: number; height: number };
type Playback = { time: number; rate?: number; playing?: boolean };

export type MediaArtifactPlayerProps = {
  kind: "audio" | "video";
  src: string;
  name: string;
  class: string;
  size?: Dimensions;
  testID?: string;
  onMetadata: (src: string, duration: number, dimensions?: Dimensions) => Playback | undefined;
  onFailure: (src: string, playback: Playback) => void;
};

export type MediaArtifactProps = {
  kind: "audio" | "video";
  src: string;
  renewSrc: () => Promise<string>;
  name: string;
  sizeBytes: number | null;
  download?: JSX.Element;
  player?: (props: MediaArtifactPlayerProps) => JSX.Element;
  testID?: string;
};

const RENEW_RETRY_WINDOW_MS = 10_000;

function NativeMediaPlayer(props: MediaArtifactPlayerProps) {
  let node: VideoRef | undefined;
  let position = { src: "", time: 0 };
  return (
    <Video
      testID={props.testID}
      role="group"
      accessibilityLabel={props.name}
      ref={(view) => { node = view; }}
      class={props.class}
      style={props.size}
      src={props.src}
      controls
      paused
      onProgress={({ currentTime }) => { position = { src: props.src, time: currentTime }; }}
      onLoad={({ duration, size }) => {
        const saved = props.onMetadata(props.src, duration, size);
        position = { src: props.src, time: saved?.time ?? 0 };
        if (saved) node?.seek(saved.time);
      }}
      onError={() => {
        if (props.src) props.onFailure(props.src, { time: position.src === props.src ? position.time : 0 });
      }}
    />
  );
}

export function MediaArtifact(props: MediaArtifactProps) {
  const duration = signal<number | null>(null);
  const dimensions = signal<Dimensions | null>(null);
  const failed = signal(false);
  const videoBounds = signal<Dimensions | null>(null);
  const Player = props.player ?? NativeMediaPlayer;
  let lastRenewAt = -Infinity;
  let resume: { src: string; playback: Playback } | undefined;
  let active = true;
  cleanup(() => { active = false; });

  const onMetadata: MediaArtifactPlayerProps["onMetadata"] = (src, seconds, size) => {
    if (src !== props.src || failed()) return undefined;
    duration.set(Number.isFinite(seconds) ? seconds : null);
    if (props.kind === "video") dimensions.set(size ?? null);
    if (!resume || resume.src === src) return undefined;
    const saved = resume.playback;
    resume = undefined;
    return saved;
  };

  const onFailure: MediaArtifactPlayerProps["onFailure"] = async (src, playback) => {
    if (src !== props.src || failed()) return;
    const now = Date.now();
    if (now - lastRenewAt < RENEW_RETRY_WINDOW_MS) {
      failed.set(true);
      return;
    }
    lastRenewAt = now;
    resume = { src, playback };
    try {
      const renewed = await props.renewSrc();
      if (active && props.src === src && renewed === src) failed.set(true);
    } catch {
      if (active && props.src === src) failed.set(true);
    }
  };

  const videoSize = () => {
    const metadata = dimensions();
    const natural = metadata && metadata.width > 0 && metadata.height > 0 ? metadata : { width: 300, height: 150 };
    const bounds = videoBounds();
    const scale = bounds ? Math.min(1, Math.max(0, bounds.width - 24) / natural.width, Math.max(0, bounds.height - 24) / natural.height) : 1;
    return { width: natural.width * scale, height: natural.height * scale };
  };
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  return (
    <View testID={props.testID} class="h-full min-h-0 flex-col">
      <ArtifactMetaBar
        testID={id("meta")}
        items={[
          formatArtifactDuration(duration()),
          formatArtifactDimensions(dimensions()),
          formatArtifactSize(props.sizeBytes),
        ]}
      />
      <If when={!failed()} else={
        <ContentState
          testID={id("failure")}
          icon={<FileTypeIcon filePath={props.name} class="size-10" />}
          title={props.name}
          description={t("filesView.artifact.media.unplayable")}
          actions={props.download}
        />
      }>
        <View
          testID={id("body")}
          class={props.kind === "video"
            ? "min-h-0 flex-1 items-center justify-center bg-surface-background p-3"
            : "flex-1 flex-col items-center justify-center gap-4 p-6"}
          onLayout={props.kind === "video" ? ({ bounds }) => {
            const { width, height } = bounds.size;
            const previous = videoBounds();
            if (previous?.width !== width || previous?.height !== height) videoBounds.set({ width, height });
          } : undefined}
        >
          <If when={props.kind === "audio"}>
            <Text class="max-w-full truncate text-[13.5px] leading-[20px] text-foreground">{props.name}</Text>
          </If>
          <Player
            testID={id("player")}
            kind={props.kind}
            src={props.src}
            name={props.name}
            class={props.kind === "video" ? "max-h-full max-w-full rounded-md" : "h-[54px] w-full max-w-lg"}
            size={props.kind === "video" ? videoSize() : undefined}
            onMetadata={onMetadata}
            onFailure={onFailure}
          />
        </View>
      </If>
    </View>
  );
}
