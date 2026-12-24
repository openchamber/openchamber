import { cleanup, host, platform, signal, Text, View } from "nsh";

import { MarkdownImage, MarkdownParagraph, MarkdownPicture, MarkdownSource, MarkdownVideo } from "../../src/ui/markdown-media";
import type { MarkdownMediaEnvironment, MarkdownMediaOwner } from "../../src/ui/markdown-media";
import {
  BARE_CLIP, IMAGE_ROW, MEDIA_FRAME, PHOTO, PNG, PROSE, SELECTED, THEME_PNG, VIDEO_PARAGRAPH, WIDE,
  markdownMediaStates, type MarkdownMediaState,
} from "../../src/ui/markdown-media.states";
import { probe } from "../probe";

const CLIP = "asset:/units/markdown-media/clip.mp4";
const ROW_PNG = "asset:/units/markdown-media/row.png";
const WIDE_PNG = "asset:/units/markdown-media/wide.png";
const DECODED = new Map([[PNG, { width: 72, height: 48 }], [THEME_PNG, { width: 72, height: 48 }], [ROW_PNG, { width: 128, height: 128 }], [WIDE_PNG, { width: 144, height: 128 }]]);

function MediaCase({ state }: { state: MarkdownMediaState }) {
  const { id, width, direction, props: { mode, settled: initialSettled, ...props } } = state;
  const observe = host.params.observe === "true";
  const completed = signal(false);
  const settled = signal(initialSettled ?? true);
  const near = signal(host.params.far !== "true");
  const connection = new AbortController();
  cleanup(() => connection.abort());
  const gallery = new Map<Parameters<NonNullable<MarkdownMediaOwner["addGallery"]>>[1], Parameters<NonNullable<MarkdownMediaOwner["addGallery"]>>[0]>();
  const owner: MarkdownMediaOwner = {
    signal: connection.signal,
    register: (source) => {
      if (observe) probe(`${id}:register:${source}`)();
      return () => { if (observe) probe(`${id}:unregister:${source}`)(); };
    },
    resolve: async (source, { video, refresh, signal }) => {
      if (observe) probe(`${id}:${refresh ? "refresh" : "resolve"}:${source}`)();
      if (state.result === "failed") throw new Error("Missing fixture media");
      if (state.result === "pending" && (state.kind !== "picture" || source !== PHOTO)) {
        return new Promise((_, reject) => {
          signal.addEventListener("abort", () => {
            if (observe) probe(`${id}:abort:${source}`)();
            reject(new Error("Fixture load cancelled"));
          }, { once: true });
        });
      }
      if (video) return CLIP;
      return source === WIDE ? WIDE_PNG : source === SELECTED ? THEME_PNG : state.kind === "paragraph" ? ROW_PNG : PNG;
    },
    load: async () => new Blob(),
    addGallery: (image, key) => {
      gallery.set(key, image);
      return () => { gallery.delete(key); };
    },
    openGallery: async (key, show) => {
      const entries = [...gallery];
      const images = await Promise.all(entries.map(async ([, image]) => ({
        url: await image.resolve(), filename: image.filename, load: image.load,
      })));
      const index = entries.findIndex(([ref]) => ref === key);
      const image = images[index];
      if (image) show({ open: true, title: image.filename, content: "", image: { ...image, gallery: images, index } });
    },
  };
  const opened = () => { probe(id)(); completed.set(true); };
  const environment = (): MarkdownMediaEnvironment | undefined => mode ? {
    owner, mode, settled: settled(),
    decodedSize: host.params.decoded === "true" ? (url) => DECODED.get(url) : undefined,
    documentAssets: state.kind === "picture" ? { colorScheme: state.scheme } : undefined,
    onShowPopup: "gallery" in state && state.gallery ? (popup) => {
      probe(`${id}:gallery:${popup.image?.filename}:${popup.image?.index}:${popup.image?.gallery?.length}`)();
      opened();
    } : undefined,
  } : undefined;
  const copy = (source: string) => { if (observe) probe(`${id}:copy:${source}`)(); };
  const body = () => {
    switch (state.kind) {
      case "image": return <MarkdownImage {...props} media={environment()} near={near()} testID={id}
        width={mode === "document" ? 72 : undefined} height={mode === "document" ? 48 : undefined}
        onCopySource={copy} openChatLink={(source) => { probe(`${id}:link:${source}`)(); opened(); }} />;
      case "video": return <MarkdownVideo {...props} media={environment()} near={near()} testID={id} onCopySource={copy} />;
      case "picture": return <MarkdownPicture media={environment()} near={near()} testID={id}>
        <MarkdownSource srcSet={`${SELECTED} 1x`} media="(prefers-color-scheme: dark)" />
        <MarkdownImage src={state.altOnly ? undefined : PHOTO} alt={props.alt} testID={id} onCopySource={copy} />
      </MarkdownPicture>;
      case "paragraph": return <MarkdownParagraph media={environment()} testID={id} style={{ width: "100%" }}
        node={state.content === "images" ? IMAGE_ROW : state.content === "video" ? VIDEO_PARAGRAPH : undefined}>
        {state.content === "images" ? <>
          <MarkdownImage src={PHOTO} testID={`${id}-first`} near={near()} onCopySource={copy} />
          <MarkdownImage src={WIDE} testID={`${id}-second`} near={near()} onCopySource={copy} />
        </> : <Text>{state.content === "video" ? BARE_CLIP : PROSE}</Text>}
      </MarkdownParagraph>;
    }
  };
  return (
    <View style={{ width: MEDIA_FRAME.column }}>
      <View testID={id} style={{ width, direction }} class="items-start">
        {body()}
        {completed() && <View testID={`${id}-opened`} class="size-px" />}
      </View>
      {observe && <View testID={`${id}-activate`} role="button" class="size-4" onPress={() => settled.set(true)} />}
      {observe && <View testID={`${id}-near`} role="button" class="size-4" onPress={() => near.set(true)} />}
      {observe && <View testID={`${id}-cancel`} role="button" class="size-4" onPress={() => connection.abort()} />}
    </View>
  );
}

export function MarkdownImageFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const selected = host.params.case;
  return <View testID="fixture" class="self-start flex-row flex-wrap items-start bg-background text-foreground antialiased text-[16px] leading-[24px]"
    style={{ width: selected ? MEDIA_FRAME.column + 2 * MEDIA_FRAME.padding : MEDIA_FRAME.width, columnGap: MEDIA_FRAME.gap, rowGap: MEDIA_FRAME.gap, padding: MEDIA_FRAME.padding }}>
    {markdownMediaStates.filter(({ id }) => !selected || id === selected).map((state) => <MediaCase state={state} />)}
  </View>;
}
