import { computed, Image, signal, Text, View } from "nsh";
import type { ViewRef } from "nsh";
import type { MarkdownSvg as ReactMarkdownSvg } from "@/components/chat/markdown/MarkdownSvg";

type RendererProps = Parameters<typeof ReactMarkdownSvg>[0];

export type MarkdownSvgBlockRef = {
  view: ViewRef;
  getSource: () => string;
};

export type MarkdownSvgProps = RendererProps & {
  onSvgFailure?: () => void;
  blockRef?: (block: MarkdownSvgBlockRef) => void;
  testID?: string;
};

const IMAGE_CLASS = "self-start max-w-full rounded-[7px] bg-white";
const SVG_ALT = "svg";

export function MarkdownSvg(props: MarkdownSvgProps) {
  const image = computed(() => ({
    src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(props.code)}`,
  }));
  const failed = signal<ReturnType<typeof image>>();
  const imageId = () => props.testID === undefined ? undefined : `${props.testID}-img`;

  const drawImage = (source: ReturnType<typeof image>) => {
    if (failed() === source) {
      return (
        <Text testID={imageId()} role="image" accessibilityLabel={SVG_ALT} class={IMAGE_CLASS}>
          {SVG_ALT}
        </Text>
      );
    }

    return (
      <Image
        testID={imageId()}
        src={source.src}
        role="image"
        accessibilityLabel={SVG_ALT}
        class={`${IMAGE_CLASS} object-contain`}
        fadeDuration={0}
        onError={() => {
          if (image() !== source || failed() === source) return;
          failed.set(source);
          props.onSvgFailure?.();
        }}
      />
    );
  };

  return (
    <View testID={props.testID} ref={(view) => props.blockRef?.({ view, getSource: () => props.code })}>
      {drawImage(image())}
    </View>
  );
}
