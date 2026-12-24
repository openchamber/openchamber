import { registerFont, resource, Text, View } from "nsh";
import type { RegisteredFont } from "nsh";

import { formatArtifactSize } from "@/components/views/files/previews/artifactMeta";
import { t } from "../lib/i18n";
import { NumberFormat } from "../lib/i18n/intl";
import { ArtifactMetaBar } from "./artifact-meta-bar";
import { ContentLoadingState, ContentState } from "./content-state";
import { FileTypeIcon } from "./file-type-icon";
import { ScrollableOverlay } from "./scrollable-overlay";

export type FontArtifactProps = {
  src: string;
  name: string;
  sizeBytes: number | null;
  path?: string;
  loadBytes?: (path: string, signal: AbortSignal) => Promise<Uint8Array<ArrayBuffer>>;
  fontFace?: RegisteredFont | "loading" | null;
  testID?: string;
};

const SAMPLE_SIZES = [48, 32, 24, 18, 14] as const;
const GLYPH_ROWS = [
  "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  "abcdefghijklmnopqrstuvwxyz",
  "0123456789 .,;:!?&@#%()[]{}<>+-=/\\*\"'",
] as const;
const sizeLabels = new NumberFormat("en-US", { useGrouping: false });

export function FontArtifact(props: FontArtifactProps) {
  const registeredFont = resource(
    () => props.fontFace === undefined ? props.src : undefined,
    async (src, { signal: abort }) => {
      const { loadBytes, path } = props;
      try {
        return await registerFont(loadBytes && path ? await loadBytes(path, abort) : src);
      } catch {
        return null;
      }
    },
  );
  const fontFace = () => {
    if (props.fontFace !== undefined) return props.fontFace;
    const face = registeredFont();
    return registeredFont.loading() || face === undefined ? "loading" : face;
  };
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  return (
    <View testID={props.testID} class="h-full min-h-0 flex-col">
      <ArtifactMetaBar testID={id("meta")} items={[props.name, formatArtifactSize(props.sizeBytes)]} />
      {() => {
        const face = fontFace();
        if (face === null) {
          return (
            <ContentState
              testID={id("failed")}
              icon={<FileTypeIcon filePath={props.name} class="size-10" />}
              title={props.name}
              description={t("filesView.artifact.font.loadFailed")}
            />
          );
        }
        if (face === "loading") {
          return <ContentLoadingState testID={id("loading")} label={t("filesView.artifact.state.loading")} />;
        }

        const fontFamily = `${JSON.stringify(face.family)}, serif`;
        return (
          <ScrollableOverlay
            testID={id("scroll")}
            frameTestID={id("scroll-frame")}
            outerClass="min-h-0 flex-1"
            contentClass="p-4"
          >
            <View class="flex-col gap-4">
              {SAMPLE_SIZES.map((size) => (
                <View testID={id(`sample-${size}`)} class="flex-row items-baseline gap-3">
                  <Text
                    testID={id(`size-${size}`)}
                    class="w-8 shrink-0 text-end font-sans text-[12.5px] leading-[18px] text-muted-foreground"
                  >
                    {sizeLabels.format(size)}
                  </Text>
                  <Text
                    testID={id(`text-${size}`)}
                    class="min-w-0 shrink break-words leading-tight text-foreground"
                    style={{ fontFamily, fontSize: size, lineHeight: size * 1.25 }}
                  >
                    {t("filesView.artifact.font.sample")}
                  </Text>
                </View>
              ))}
              <View testID={id("glyphs")} class="mt-2 flex-col gap-1 border-t border-edge-muted pt-4 text-foreground">
                {GLYPH_ROWS.map((row, index) => (
                  <Text
                    testID={id(`glyph-${index}`)}
                    class="break-all"
                    style={{ fontFamily, fontSize: 20, lineHeight: 32.5 }}
                  >
                    {row}
                  </Text>
                ))}
              </View>
            </View>
          </ScrollableOverlay>
        );
      }}
    </View>
  );
}
