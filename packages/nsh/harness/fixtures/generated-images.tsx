import { View } from "nsh";

import { Toaster } from "../../src/ui/sonner";
import { GeneratedImages } from "../../src/ui/generated-images";
import { generatedImagesPart, generatedImagesStates } from "../../src/ui/generated-images.states";
import { probe } from "../probe";

export const GENERATED_IMAGES_DIRECTORY = "/workspace/openchamber";

export function GeneratedImagesFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {generatedImagesStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <GeneratedImages
            testID={id}
            {...props}
            part={generatedImagesPart}
            directory={GENERATED_IMAGES_DIRECTORY}
            downloadImage={(request) => {
              probe(`${id}:download:${request.path}:${request.directory}:${request.sessionId}:${request.messageId}`)();
              return id === "generated-images-two" && request.path === props.paths[0] ? Promise.reject(new Error("denied")) : Promise.resolve();
            }}
          />
        </View>
      ))}
      <Toaster />
    </View>
  );
}
