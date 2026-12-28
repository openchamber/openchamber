import { cleanup, computed, effect, Image, pixelRatio, signal, untracked, Video, View } from "nsh";
import type { TextViewBlock, TextViewImage, TextViewInline } from "nsh/base";

import { isBareVideoUrl, isVideoSource, markdownMediaFilename } from "@/components/chat/markdown/markdownVideo";

import { cx } from "./class-names";
import { Icon } from "./icon";
import { pickImageSource } from "./markdown-image-source";
import {
  BARE_VIDEO,
  IMAGE_ROW,
  incompleteMedia,
  MediaLabel,
  remoteMedia,
  type MediaAsset,
  type MediaDocument,
  type MediaProps,
  type MediaSize,
} from "./markdown-renderer-model";

// One image or video of the document. A document image draws the `srcset` / `<picture>` candidate it
// picks for the screen, made again when the pick changes (a new width, scale or appearance).
export function MarkdownMedia(props: MediaProps) {
  if (props.media.mode !== "document" || (!props.image.srcset && !props.image.sources?.length)) {
    return <MarkdownMediaSource {...props} source={props.image.src} />;
  }
  const picked = computed(() => pickImageSource(props.image, props.media.width(), pixelRatio(), props.media.scheme()));
  return () => {
    const source = picked();
    const name = markdownMediaFilename(props.image.src, props.image.alt ?? "");
    if (source === null) return <MediaLabel source={props.image.src} name={name} title={props.image.title} linked={props.linked} />;
    return untracked(() => <MarkdownMediaSource {...props} source={source} />);
  };
}

const PLAYER_ROOM = "my-[10.4px]";
const points = (length: TextViewImage["width"]) => (Number(length) > 0 ? Number(length) : undefined);

// One source of the document: registered with the owner while it shows, resolved through it once it is
// near the screen.
function MarkdownMediaSource(props: MediaProps & { source: string }) {
  const { owner, mode, onShowPopup } = props.media;
  const source = props.source;
  const alt = props.image.alt ?? "";
  const name = markdownMediaFilename(source, alt);
  if (incompleteMedia(source) || !source) return null;
  const video = props.video === true || (!props.linked && isVideoSource(source, alt));
  if (!owner || (mode !== "document" && !video && (remoteMedia(source) || props.linked))) {
    return <MediaLabel source={source} name={name} title={props.image.title} linked={props.linked} />;
  }
  if (props.linked && (mode !== "document" || video)) return <MediaLabel source={source} name={name} linked />;
  const registration = owner.register(source, alt);
  cleanup(registration.unregister);
  // Undefined while it resolves, null once it failed.
  const asset = signal<MediaAsset | null | undefined>(undefined);
  // As React's: images wait for the screen in chat and in documents, videos in chat only.
  const lazy = video ? mode === "assistant" : mode !== "local";
  const active = () => (!lazy || props.media.near(props.nearKey)) && (mode !== "assistant" || props.media.settled());
  effect(() => {
    if (!active()) return;
    let live = true;
    const read = video ? owner.resolveVideo(registration.image) : owner.resolve(registration.image);
    void read.then((value) => { if (live) asset.set(value); }, () => { if (live) asset.set(null); });
    return () => { live = false; };
  });
  let disposed = false;
  const reportSize = (size: MediaSize | null) => { if (!disposed) props.onSize?.(size); };
  cleanup(() => {
    props.onSize?.(null);
    disposed = true;
  });

  // React's MarkdownVideo recovery after a playback error: a runtime-owned remote URL gets a fresh
  // token, a local video is resolved again past the kept read, at most once in 10 s; the player then
  // loads again where it was, playing if it played. Otherwise the video fails to its label.
  let lastRetry = 0;
  let resume: { time: number; playing: boolean } | null = null;
  let position = { time: 0, at: 0, advancing: false };
  let player: { seek(seconds: number): void } | undefined;
  const paused = signal(true);
  const waitsForPlay = signal(video && mode !== "document" && remoteMedia(source));
  const recover = () => {
    const now = Date.now();
    if (now - lastRetry < 10_000) {
      asset.set(null);
      return;
    }
    lastRetry = now;
    resume = { time: position.time, playing: position.advancing && now - position.at < 1500 };
    const read = remoteMedia(source) ? owner.refreshVideo(registration.image) : owner.resolveVideo(registration.image, true);
    void read.then((next) => { if (!disposed) asset.set(next ?? null); }, () => { if (!disposed) asset.set(null); });
  };

  const gallery = mode === "assistant" && Boolean(onShowPopup);
  const openGallery = () => {
    void owner.gallery(registration.image).then((found) => {
      const current = found?.items[found.index];
      if (!found || !current || !onShowPopup) return;
      const items = found.items.map((item) => ({ url: item.src, filename: item.filename, load: item.load }));
      onShowPopup({
        open: true,
        title: current.filename,
        content: "",
        metadata: { tool: "markdown-image-preview", filename: current.filename },
        image: { url: current.src, filename: current.filename, load: current.load, gallery: items, index: found.index },
      });
    }, () => undefined);
  };
  const natural = signal<MediaSize | null>(null);
  const aspect = () => {
    const size = natural();
    return size && (gallery || props.fill) ? { aspectRatio: size.width / size.height } : undefined;
  };
  const documentSize = () => {
    const size = natural();
    const { width } = props.image;
    const given = { width: points(width), height: points(props.image.height) };
    const aspectRatio = given.width && given.height ? given.width / given.height : size ? size.width / size.height : undefined;
    if (width !== undefined && !given.width) return { width, aspectRatio };
    const wanted = given.width ?? (given.height ? aspectRatio && given.height * aspectRatio : size?.width);
    return wanted && { width: Math.min(wanted, props.media.width() || wanted), aspectRatio };
  };
  const shownWidth = () => {
    const size = natural();
    return size && !props.fill ? { width: Math.min(size.width, 480, (480 * size.width) / size.height) } : undefined;
  };
  const playerSize = () => {
    const size = natural();
    const aspectRatio = (size?.width || 300) / (size?.height || 150);
    return { width: Math.min(size?.width || 300, 480 * aspectRatio), aspectRatio };
  };
  return () => {
    const loaded = asset();
    const state = loaded === null ? "failed" : active() && loaded === undefined ? "loading" : undefined;
    if (!loaded) return <MediaLabel source={source} name={name} title={props.image.title} linked={false} state={state} />;
    if (video && waitsForPlay()) {
      return (
        <View
          role="button"
          accessibilityLabel={props.image.title || name}
          class={cx("h-[150px] w-[300px] max-w-full items-center justify-center rounded-lg bg-color-black text-white", PLAYER_ROOM)}
          onPress={() => {
            paused.set(false);
            waitsForPlay.set(false);
          }}
        >
          <Icon name="play" class="size-5" />
        </View>
      );
    }
    if (video) {
      return (
        <Video
          ref={(node: { seek(seconds: number): void }) => { player = node; }}
          src={loaded.src}
          controls
          paused={paused()}
          class={cx("max-w-full overflow-hidden rounded-lg", PLAYER_ROOM)}
          style={playerSize()}
          accessibilityLabel={props.image.title || name}
          onLoad={({ size }) => {
            if (size) natural.set(size);
            const saved = resume;
            resume = null;
            if (!saved) return;
            player?.seek(saved.time);
            if (saved.playing) paused.set(false);
          }}
          onProgress={(event: { currentTime: number }) => {
            position = { time: event.currentTime, at: Date.now(), advancing: event.currentTime > position.time };
          }}
          onError={recover}
        />
      );
    }
    const image = (
      <Image
        src={loaded.src}
        accessibilityLabel={alt || name}
        class={mode === "document" ? "object-fill" : props.fill || (gallery && natural()) ? "w-full rounded-lg" : "max-h-[30rem] max-w-full rounded-lg"}
        // Read in the prop's own JSX expression, so a size arriving restyles the image instead of making it again.
        style={mode === "document" ? documentSize() || undefined : aspect()}
        onLoad={(event: { size: MediaSize }) => {
          const known = untracked(natural);
          if (event.size.width > 0 && event.size.height > 0 && (known?.width !== event.size.width || known.height !== event.size.height)) {
            natural.set(event.size);
            reportSize(event.size);
          }
        }}
        onError={() => {
          reportSize(null);
          asset.set(null);
        }}
      />
    );
    if (mode === "document") return image;
    const shown = !gallery ? image : (
      <View
        role="button"
        accessibilityLabel={name}
        class={cx("overflow-hidden rounded-lg bg-muted/10", props.fill ? "w-full" : "max-w-full")}
        style={shownWidth()}
        onPress={openGallery}
      >
        {image}
      </View>
    );
    return (
      <View class={props.fill ? "w-full" : "max-w-full"}>
        <View class={props.fill ? "w-full" : "my-1 me-1 max-w-[480px]"}>{shown}</View>
      </View>
    );
  };
}

export function MarkdownImageRow(props: { media: MediaDocument; images: readonly TextViewImage[]; class: string }) {
  const sizes = signal<ReadonlyMap<number, MediaSize>>(new Map());
  const report = (index: number, size: MediaSize | null) => {
    const previous = untracked(sizes);
    const known = previous.get(index);
    if (size ? known?.width === size.width && known.height === size.height : !known) return;
    const next = new Map(previous);
    if (size) next.set(index, size);
    else next.delete(index);
    sizes.set(next);
  };
  const ready = () => sizes().size === props.images.length;
  const rowStyle = () => {
    if (!ready()) return undefined;
    const known = [...sizes().values()];
    const ratios = known.reduce((sum, size) => sum + size.width / size.height, 0);
    const height = Math.min(480, ...known.map((size) => size.height));
    return { maxWidth: height * ratios + (known.length - 1) * 8 };
  };
  const itemStyle = (index: number) => {
    const size = ready() ? sizes().get(index) : undefined;
    if (!size) return undefined;
    const ratio = size.width / size.height;
    return { flexGrow: ratio, flexShrink: 1, flexBasis: 0, minWidth: 128 * ratio, maxWidth: Math.min(size.width, 480 * ratio) };
  };
  return (
    <View class={cx(props.class, "flex-row flex-wrap items-start", ready() ? "gap-2" : "gap-x-[0.1875rem]")} style={rowStyle()}>
      {props.images.map((image, index) => (
        <View class={ready() ? undefined : "max-w-full"} style={itemStyle(index)}>
          <MarkdownMedia media={props.media} image={image} linked={false} fill={ready()} onSize={(size) => report(index, size)} />
        </View>
      ))}
    </View>
  );
}

const meaningfulInlines = (content: readonly TextViewInline[]) =>
  content.filter((inline) => inline.type !== "text" || inline.text.trim().length > 0);

// The custom block keeps the paragraph as its child, so a selection copies it as before (TextView
// writes a custom block's children as text and as Markdown; renderCustom draws it).
function mediaParagraph(paragraph: Extract<TextViewBlock, { type: "paragraph" }>, rows: boolean, videos: boolean): TextViewBlock | null {
  const nodes = meaningfulInlines(paragraph.content);
  if (rows && nodes.length > 1 && nodes.every((node) => node.type === "image")) {
    return { type: "custom", name: IMAGE_ROW, data: nodes, children: [paragraph] };
  }
  const link = nodes.length === 1 ? nodes[0] : undefined;
  const only = link?.type === "link" && link.content.length === 1 ? link.content[0] : undefined;
  if (videos && link?.type === "link" && only?.type === "text" && only.text === link.url && isBareVideoUrl(link.url)) {
    return { type: "custom", name: BARE_VIDEO, attributes: { src: link.url }, children: [paragraph] };
  }
  return null;
}

// The document's blocks with React's media paragraphs made custom nodes, wherever a paragraph sits;
// null when there is none, so the view keeps its Markdown.
export function mediaBlocks(blocks: readonly TextViewBlock[], rows: boolean, videos: boolean): TextViewBlock[] | null {
  let changed = false;
  const next = blocks.map((block): TextViewBlock => {
    if (block.type === "paragraph") {
      const media = mediaParagraph(block, rows, videos);
      if (!media) return block;
      changed = true;
      return media;
    }
    if (block.type === "blockquote" || block.type === "details") {
      const children = mediaBlocks(block.children, rows, videos);
      if (!children) return block;
      changed = true;
      return { ...block, children };
    }
    if (block.type === "list") {
      let itemsChanged = false;
      const items = block.items.map((item) => {
        const children = mediaBlocks(item.children, rows, videos);
        if (!children) return item;
        itemsChanged = true;
        return { ...item, children };
      });
      if (!itemsChanged) return block;
      changed = true;
      return { ...block, items };
    }
    return block;
  });
  return changed ? next : null;
}
