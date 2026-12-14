import { effect, host, platform, signal, Video, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { FOCUS_FILL } from "../../src/ui/focus";
import { MediaArtifact } from "../../src/ui/media-artifact";
import type { MediaArtifactPlayerProps } from "../../src/ui/media-artifact";
import { MEDIA_FIXTURE_LOCALE, MEDIA_FRAME_HEIGHT, mediaArtifactStates } from "../../src/ui/media-artifact.states";
import type { MediaArtifactState } from "../../src/ui/media-artifact.states";
import { probe } from "../probe";

const INITIAL_SOURCE = "media-initial";
const RENEWED_SOURCE = "media-renewed";
const PLAYBACK = { time: 123, rate: 1.5, playing: true };

function FixturePlayer(props: MediaArtifactPlayerProps & {
  stage: MediaArtifactState["stage"];
  failures?: number;
}) {
  let reportedFailures = 0;
  effect(() => {
    const src = props.src;
    if (props.failures === undefined) {
      if (props.stage === "ready" || props.stage === "rejected-after-metadata") {
        const video = props.kind === "video";
        props.onMetadata(src, video ? 3 : 2, video ? { width: 160, height: 90 } : undefined);
      }
      if (props.stage === "same-url" || props.stage === "rejected-after-metadata") {
        props.onFailure(src, { time: 0 });
      }
    } else if (props.failures > reportedFailures) {
      reportedFailures = props.failures;
      props.onFailure(src, PLAYBACK);
    }
  });
  effect(() => {
    if (props.src !== RENEWED_SOURCE) return;
    probe(`source:${props.src}`)();
    const saved = props.onMetadata(props.src, 180);
    if (saved) probe(`resume:${saved.time}:${saved.rate}:${saved.playing}`)();
  });
  return (
    <Video
      testID={props.testID}
      role="group"
      accessibilityLabel={props.name}
      class={props.class}
      style={props.size}
      src=""
      controls
      paused
    />
  );
}

function MediaFrame({ state, scenario }: { state: MediaArtifactState; scenario?: string }) {
  const { id, width, direction, stage, download, props } = state;
  const source = signal(INITIAL_SOURCE);
  const failures = signal(0);
  const renewSrc = async () => {
    probe(`${id}:renew`)();
    if (stage === "rejected-after-metadata" || scenario === "rejected") throw new Error("renewal refused");
    if (scenario === "renewed") source.set(RENEWED_SOURCE);
    return source();
  };
  const Player = (playerProps: MediaArtifactPlayerProps) => (
    <FixturePlayer {...playerProps} stage={stage} failures={scenario ? failures() : undefined} />
  );

  return (
    <View>
      <View testID={`${id}-frame`} style={{ width, height: MEDIA_FRAME_HEIGHT, direction }}>
        <MediaArtifact
          {...props}
          testID={id}
          src={source()}
          renewSrc={renewSrc}
          player={Player}
          download={download ? (
            <Button
              testID={`${id}-download`}
              label={t("filesView.editor.saveFile")}
              variant="outline"
              size="sm"
              class={FOCUS_FILL}
              disabled={download === "disabled"}
              onPress={probe(`${id}:download`)}
            />
          ) : undefined}
        />
      </View>
      <If when={scenario}>
        <Button testID="media-report-error" label="Report media error" onPress={() => failures.set(failures() + 1)} />
      </If>
    </View>
  );
}

export function MediaArtifactFixture() {
  const scenario = String(host.params.mediaScenario ?? "");
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  if (!scenario) void showLocale(MEDIA_FIXTURE_LOCALE);
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased" style={{ direction: "ltr" }}>
      <If when={scenario} else={
        <If when={locale() === MEDIA_FIXTURE_LOCALE}>
          {[0, 3, 6].map((start) => (
            <View class="items-start gap-3">
              {mediaArtifactStates.slice(start, start + 3).map((state) => <MediaFrame state={state} />)}
            </View>
          ))}
        </If>
      }>
        <MediaFrame state={mediaArtifactStates[0]} scenario={scenario} />
      </If>
    </View>
  );
}
