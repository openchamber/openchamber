import { host, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { ImageArtifact } from "../../src/ui/image-artifact";
import { imageArtifactStates } from "../../src/ui/image-artifact.states";
import { probe } from "../probe";

export function ImageArtifactFixture() {
  if (host.params.locale === "ar") void showLocale("ar");
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {imageArtifactStates.map(({ id, width, height, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, height, direction }}>
          <ImageArtifact
            testID={id}
            src={props.src}
            name={props.name}
            sizeBytes={props.sizeBytes}
            lead={props.lead}
            neighbors={props.neighbors
              ? {
                  previous: { name: props.neighbors.previous, open: probe(`previous:${id}`) },
                  next: { name: props.neighbors.next, open: probe(`next:${id}`) },
                }
              : null}
            fullscreen={props.fullscreen ? { active: props.fullscreen.active, toggle: probe(`fullscreen:${id}`) } : undefined}
            onRetry={probe(`retry:${id}`)}
          />
        </View>
      ))}
    </View>
  );
}
