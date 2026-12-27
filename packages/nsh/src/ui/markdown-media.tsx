import { cleanup, computed, context, effect, Image, keymap, pixelRatio, resource, signal, Text, untracked, Video, View, windowSize } from "nsh";
import type { Accessor, ImageProps as NativeImageProps, JSX, VideoProps as NativeVideoProps, VideoRef, ViewRef, ViewStyle } from "nsh";

import type { MarkdownParagraph as ReactMarkdownParagraph } from "@/components/chat/markdown/MarkdownMedia";
import { hasMarkdownMediaCredentials, isBareVideoUrl, isVideoSource, markdownMediaCopySource, markdownMediaFilename } from "@/components/chat/markdown/markdownVideo";
import type { ToolPopupContent } from "@/components/chat/message/types";
import { openUrl } from "../host/open-url";
import { t } from "../lib/i18n";
import { Button } from "./button";
import { Icon } from "./icon";
import { KeepAliveVisible } from "./keep-alive/keep-alive";
import { Spinner } from "./spinner";

type Size = { width: number; height: number };
type ResolveOptions = { video: boolean; refresh: boolean; signal: AbortSignal };
type GalleryImage = { source: string; filename: string; resolve: () => Promise<string>; load: () => Promise<Blob> };
type ShowPopup = (popup: ToolPopupContent, trigger: ViewRef | null) => void;
export type MarkdownNode = NonNullable<Parameters<typeof ReactMarkdownParagraph>[0]["node"]>;

export type MarkdownMediaOwner = {
  signal: AbortSignal;
  resolve: (source: string, options: ResolveOptions) => Promise<string>;
  register?: (source: string) => () => void;
  addGallery?: (image: GalleryImage, key: ViewRef) => () => void;
  openGallery?: (key: ViewRef, show: (popup: Parameters<ShowPopup>[0]) => void) => Promise<void>;
  load?: (source: string) => Promise<Blob>;
};

export type MarkdownMediaEnvironment = {
  mode: "assistant" | "local" | "document";
  settled: boolean;
  owner: MarkdownMediaOwner;
  documentAssets?: { colorScheme: "light" | "dark" };
  decodedSize?: (url: string) => Size | undefined;
  onShowPopup?: ShowPopup;
};

type NodeProps = {
  node?: MarkdownNode;
  "data-oc-media-source"?: string;
  media?: MarkdownMediaEnvironment;
  linked?: boolean;
  near?: boolean;
  presentation?: { purpose?: "copy" | "image"; disableLinkSafety?: boolean };
  openChatLink?: (source: string) => void;
  runtimeRawVideoUrl?: string;
  runtimeVideoSignal?: AbortSignal;
  refreshVideoUrl?: (source: string, signal: AbortSignal) => Promise<string | undefined>;
  matchesMedia?: (query: string) => boolean;
  onCopySource?: (source: string) => void | (() => void);
  testID?: string;
};

type BoxProps = NodeProps & {
  className?: string;
  style?: ViewStyle;
  title?: string;
  dir?: "ltr" | "rtl" | "auto";
  "aria-label"?: string;
};

export type MarkdownImageProps = BoxProps & {
  src?: string;
  srcSet?: string;
  sizes?: string;
  alt?: string;
  width?: number | string;
  height?: number | string;
  onLoad?: NativeImageProps["onLoad"];
  onError?: NativeImageProps["onError"];
};
export type MarkdownVideoProps = BoxProps & {
  src?: string;
  onLoadedMetadata?: NativeVideoProps["onLoad"];
  onError?: NativeVideoProps["onError"];
};
export type MarkdownSourceProps = Omit<NodeProps, "media"> & {
  media?: string;
  environment?: MarkdownMediaEnvironment;
  srcSet?: string;
  sizes?: string;
  src?: string;
  type?: string;
  width?: number | string;
  height?: number | string;
};
type ContainerProps = BoxProps & { children?: JSX.Element };

const remoteSource = (source: string) => /^(?:https?:)?\/\//i.test(source);
const incomplete = (source: string) => source === "streamdown:incomplete-image";
const sourceOf = (props: NodeProps & { src?: string }) => props["data-oc-media-source"] ?? props.src ?? "";
const safeSource = (source: string) => !/^\s*(?:javascript|vbscript):/i.test(source.replace(/[\u0000-\u001f]/g, ""));
const directionStyle = (dir: BoxProps["dir"]) => dir === "rtl" || dir === "ltr" ? dir : undefined;
const part = (id: string | undefined, suffix: string) => id ? `${id}-${suffix}` : undefined;
const Media = context<Accessor<MarkdownMediaEnvironment | undefined>>(() => undefined);
const Row = context<{ report: (key: symbol, size: Size) => () => void; ready: Accessor<boolean> } | null>(null);

type Candidate = { source: string; density: number; width?: number };
type PictureCandidate = { candidates: readonly Candidate[]; width?: number; height?: number; sizes?: string };
const Picture = context<{
  near: Accessor<boolean | undefined>;
  matchesMedia: Accessor<NodeProps["matchesMedia"]>;
  current: Accessor<PictureCandidate | undefined>;
  add: (read: Accessor<PictureCandidate | undefined>) => () => void;
} | null>(null);

function bindCopySource(props: NodeProps, source: Accessor<string>) {
  effect(() => {
    const value = source();
    if (value && !incomplete(value) && safeSource(value)) return props.onCopySource?.(markdownMediaCopySource(value));
  });
}

function MediaLabel(props: NodeProps & { source: string; name: string; title?: string; state?: "loading" | "failed" }) {
  const isLink = () => remoteSource(props.source) && !props.linked && !hasMarkdownMediaCredentials(props.source);
  const title = () => props.state === "failed" ? t("common.image.loadFailed") : props.title;
  let releaseSpace: (() => void) | undefined;
  const release = () => { releaseSpace?.(); releaseSpace = undefined; };
  cleanup(release);
  const open = (modified: boolean) => {
    if (!isLink()) return;
    if (!modified && !props.presentation?.purpose && !props.presentation?.disableLinkSafety && props.openChatLink) {
      props.openChatLink(props.source);
      return;
    }
    const url = props.source.startsWith("//") ? `https:${props.source}` : props.source;
    void openUrl(url).catch(() => {});
  };
  return (
    <View
      testID={part(props.testID, "label")}
      class={`self-start flex-row items-center gap-1 align-text-bottom text-muted-foreground ${isLink() ? "cursor-pointer focus-visible:bg-interactive-hover" : ""}`}
      role={isLink() ? "link" : undefined}
      accessibilityLabel={isLink() ? props.name : undefined}
      accessibilityDescription={title()}
      tooltip={title() ? <Text>{title()}</Text> : undefined}
      focusable={isLink()}
      onFocus={isLink() ? () => {
        release();
        releaseSpace = keymap.bind("space", () => {}, { forFocus: true, when: "always", overFocused: true });
      } : undefined}
      onBlur={release}
      onPress={isLink() ? (event) => {
        const { alt, control, shift, platform } = event.modifiers;
        open(alt || control || shift || platform);
      } : undefined}
    >
      {props.state === "loading" ? <Spinner class="size-3.5" /> : (
        <View accessibilityElementsHidden>
          <Icon name={props.state === "failed" ? "error-warning" : "file-image"} class="size-3.5 shrink-0" />
        </View>
      )}
      <Text class="min-w-0 break-words">{props.name}</Text>
    </View>
  );
}

function useSource(owner: Accessor<MarkdownMediaOwner | undefined>, source: Accessor<string>, active: Accessor<boolean>, video = false) {
  return resource(() => {
    const current = owner();
    const value = source();
    if (!current || !value || !active() || current.signal.aborted) return false;
    return { current, value };
  }, async ({ current, value }, { signal }) => {
    const request = AbortSignal.any([signal, current.signal]);
    if (!safeSource(value)) throw new Error("Unsupported media scheme");
    await Promise.resolve();
    if (request.aborted) throw new Error("Cancelled media");
    const url = await current.resolve(value, { video, refresh: false, signal: request });
    if (request.aborted || !url || !safeSource(url)) throw new Error("Unavailable media");
    return { current, value, url };
  });
}

function useConnectedOwner(media: Accessor<MarkdownMediaEnvironment | undefined>) {
  const visible = KeepAliveVisible();
  const declared = computed(() => media()?.owner);
  const disconnected = signal<AbortSignal | undefined>(undefined);
  effect(() => {
    const connection = declared()?.signal;
    if (!connection) return;
    const disconnect = () => disconnected.set(connection);
    if (connection.aborted) {
      disconnect();
      return;
    }
    connection.addEventListener("abort", disconnect, { once: true });
    return () => connection.removeEventListener("abort", disconnect);
  });
  return computed(() => {
    const owner = declared();
    return visible() && owner && owner.signal !== disconnected() && !owner.signal.aborted ? owner : undefined;
  });
}

function useSrcSet(owner: Accessor<MarkdownMediaOwner | undefined>, source: Accessor<string | undefined>, active: Accessor<boolean>) {
  const resolved = resource(() => {
    const current = owner();
    const value = source();
    return current && value && active() && !current.signal.aborted ? { current, value } : false;
  }, async ({ current, value }, { signal }) => {
    const request = AbortSignal.any([signal, current.signal]);
    const candidates = await Promise.all(value.split(",").map(async (part) => {
      const [address, descriptor] = part.trim().split(/\s+/);
      if (!address || !safeSource(address)) return null;
      const url = await current.resolve(address, { video: false, refresh: false, signal: request });
      if (!url || !safeSource(url)) return null;
      const amount = Number.parseFloat(descriptor ?? "1") || 1;
      return { source: url, density: descriptor?.endsWith("x") ? amount : 1, width: descriptor?.endsWith("w") ? amount : undefined };
    }));
    return { current, value, candidates: candidates.filter((candidate) => candidate !== null) };
  });
  return () => {
    const result = resolved();
    return active() && result && result.current === owner() && !result.current.signal.aborted && result.value === source() ? result.candidates : undefined;
  };
}

function pickCandidate(candidates: readonly Candidate[] | undefined, width: number) {
  if (!candidates?.length) return undefined;
  const density = pixelRatio();
  const scale = (candidate: Candidate) => candidate.width && width > 0 ? candidate.width / width : candidate.density;
  const ordered = [...candidates].sort((a, b) => scale(a) - scale(b));
  return ordered.find((candidate) => scale(candidate) >= density)?.source ?? ordered.at(-1)?.source;
}

function matchesSizeQuery(query: string, scheme?: "light" | "dark") {
  const { width, height } = windowSize();
  return query.split(",").some((option) => option.toLowerCase().split(/\s+and\s+/).every((part) => {
    const term = part.trim();
    if (term === "all" || term === "screen") return true;
    const color = /^\(\s*prefers-color-scheme\s*:\s*(light|dark)\s*\)$/.exec(term);
    if (color) return color[1] === (scheme ?? "light");
    const orientation = /^\(\s*orientation\s*:\s*(portrait|landscape)\s*\)$/.exec(term);
    if (orientation) return orientation[1] === (width > height ? "landscape" : "portrait");
    const size = /^\(\s*(?:(min|max)-)?(width|height)\s*:\s*(-?\d+(?:\.\d+)?)(px|em|rem)\s*\)$/.exec(term);
    if (!size) return false;
    const pixels = Number(size[3]) * (size[4] === "px" ? 1 : 16);
    const actual = size[2] === "width" ? width : height;
    return size[1] === "min" ? actual >= pixels : size[1] === "max" ? actual <= pixels : actual === pixels;
  }));
}

function slotWidth(sizes: string | undefined, matches: (query: string) => boolean, fallback: number) {
  for (const option of sizes?.split(",") ?? []) {
    const length = /^(.*?)\s*(\d+(?:\.\d+)?)(px|vw|em|rem)\s*$/.exec(option);
    if (!length || length[1] && !matches(length[1])) continue;
    return Number(length[2]) * (length[3] === "vw" ? windowSize().width / 100 : length[3] === "px" ? 1 : 16);
  }
  return fallback || windowSize().width;
}

function numericDimension(value: string | number | undefined) {
  const text = String(value ?? "").trim();
  return /^\d+$/.test(text) ? Number(text) : undefined;
}

function isRuntimeVideo(source: string, rawUrl: string | undefined) {
  if (!rawUrl) return false;
  try {
    const raw = new URL(rawUrl);
    const candidate = new URL(source, raw);
    return raw.origin === candidate.origin && raw.pathname === candidate.pathname && candidate.searchParams.has("oc_url_token");
  } catch {
    return false;
  }
}

function AltImage(props: MarkdownImageProps) {
  return <View testID={part(props.testID, "image")} role="image" accessibilityLabel={props.alt || props.title}
    style={{ width: numericDimension(props.width), height: numericDimension(props.height) }}>
    {props.alt && <Text>{props.alt}</Text>}
  </View>;
}

export function MarkdownImage(props: MarkdownImageProps) {
  const inherited = Media();
  const picture = Picture();
  const media = () => props.media ?? inherited();
  const source = () => sourceOf(props);
  bindCopySource(props, source);
  return () => {
    if (incomplete(source())) return null;
    if (!props.linked && isVideoSource(source(), props.alt ?? "")) {
      return <MarkdownVideo {...props} src={source()} title={props.title || props.alt} onError={undefined} onCopySource={undefined} />;
    }
    if (!source()) {
      if (media()?.mode !== "document") return null;
      if (!picture) return <AltImage {...props} />;
    }
    if (media()?.mode !== "document" && (remoteSource(source()) || props.linked)) {
      return <MediaLabel {...props} source={source()} name={markdownMediaFilename(source(), props.alt)} />;
    }
    return <OwnedImage {...props} media={media()} />;
  };
}

function OwnedImage(props: MarkdownImageProps) {
  const row = Row();
  const picture = Picture();
  const rowKey = Symbol();
  const source = computed(() => sourceOf(props));
  const owner = useConnectedOwner(() => props.media);
  const assistant = () => props.media?.mode === "assistant";
  const documentMode = () => props.media?.mode === "document";
  const active = computed(() => Boolean(props.media && (props.near ?? picture?.near() ?? true) && (!assistant() || props.media.settled)));
  const loaded = useSource(owner, source, active);
  const sourceSet = useSrcSet(owner, () => props.srcSet, () => active() && documentMode());
  const pictureSource = () => documentMode() ? picture?.current() : undefined;
  const desiredWidth = () => pictureSource()?.width ?? numericDimension(props.width);
  const desiredHeight = () => pictureSource()?.height ?? numericDimension(props.height);
  const src = computed(() => {
    const current = loaded();
    const url = current && current.current === owner() && current.value === source() && !current.current.signal.aborted ? current.url : undefined;
    if (!url && source()) return undefined;
    if (documentMode()) {
      const selected = pictureSource();
      const matches = props.matchesMedia ?? picture?.matchesMedia() ?? ((query: string) => matchesSizeQuery(query, props.media?.documentAssets?.colorScheme));
      const width = desiredWidth() ?? 0;
      const fromPicture = pickCandidate(selected?.candidates, slotWidth(selected?.sizes, matches, width));
      const fromImage = url ? pickCandidate(sourceSet(), slotWidth(props.sizes, matches, width)) : undefined;
      if (fromPicture || fromImage) return fromPicture ?? fromImage;
    }
    return url;
  });
  type Attempt = { load: ReturnType<typeof loaded>; url: string };
  const attempt = computed<Attempt | undefined>((previous) => {
    const url = src();
    const load = loaded();
    if (!url) return undefined;
    return previous && previous.load === load && previous.url === url ? previous : { load, url };
  });
  const dimensions = signal<{ attempt: ReturnType<typeof attempt>; size: Size } | null>(null);
  const decodeFailure = signal<ReturnType<typeof attempt>>(undefined);
  const size = () => dimensions()?.attempt === attempt() ? dimensions()?.size : undefined;
  const failed = () => loaded.state() === "errored" && !src() || Boolean(attempt() && decodeFailure() === attempt());
  const drawn = () => Boolean(size()) && !failed();
  const name = () => markdownMediaFilename(source(), props.alt);
  const gallery = () => assistant() && Boolean(props.media?.onShowPopup) && !props.linked;
  const galleryKey = signal<ViewRef | null>(null);
  const trigger = signal<ViewRef | null>(null);
  const lifetime = new AbortController();
  cleanup(() => lifetime.abort());

  effect(() => {
    const current = owner();
    const value = source();
    if (current && value && safeSource(value)) return current.register?.(value);
  });
  effect(() => {
    const current = attempt();
    const decoded = current && props.media?.decodedSize?.(current.url);
    if (decoded) dimensions.set({ attempt: current, size: decoded });
  });
  effect(() => {
    const currentSize = size();
    if (row && drawn() && currentSize) return row.report(rowKey, currentSize);
  });
  effect(() => {
    const current = owner();
    const url = src();
    const ref = galleryKey();
    const value = source();
    if (!current?.addGallery || !current.load || !drawn() || !url || !ref || !gallery()) return;
    const request = AbortSignal.any([current.signal, lifetime.signal]);
    const load = current.load;
    return current.addGallery({
      source: markdownMediaCopySource(value),
      filename: name(),
      resolve: () => url.startsWith("data:") ? Promise.resolve(url) : current.resolve(value, { video: false, refresh: true, signal: request }),
      load: () => load(value),
    }, ref);
  });

  const openGallery = () => {
    const current = owner();
    const ref = galleryKey();
    const show = props.media?.onShowPopup;
    const button = trigger();
    if (!current?.openGallery || !ref || !show || !drawn()) return;
    const value = source();
    void current.openGallery(ref, (popup) => {
      if (!lifetime.signal.aborted && !current.signal.aborted && current === owner() && value === source() && ref === galleryKey()) {
        show(popup, button);
      }
    }).catch(() => {});
  };
  const image = (current: ReturnType<typeof attempt>) => {
    const url = current?.url;
    const intrinsic = () => size();
    const imageWidth = () => desiredWidth() ?? intrinsic()?.width;
    const imageHeight = () => desiredHeight() ?? intrinsic()?.height;
    const ratio = () => (imageWidth() && imageHeight()) ? Number(imageWidth()) / Number(imageHeight()) : undefined;
    return <Image
      testID={documentMode() || drawn() ? part(props.testID, "image") : undefined}
      src={url}
      role={url || documentMode() ? "image" : undefined}
      accessibilityElementsHidden={!url || !documentMode() && !drawn()}
      accessibilityLabel={props["aria-label"] ?? (props.alt || name())}
      accessibilityDescription={props.title}
      tooltip={props.title && <Text>{props.title}</Text>}
      fadeDuration={0}
      class={documentMode() ? props.className : "max-h-[30rem] max-w-full object-contain"}
      style={{
        width: row?.ready() ? "100%" : imageWidth(),
        height: ratio() ? undefined : imageHeight(),
        aspectRatio: ratio(),
        ...props.style,
        direction: directionStyle(props.dir) ?? props.style?.direction,
        visibility: !url || !documentMode() && !drawn() ? "hidden" : undefined,
        position: !documentMode() && !drawn() ? "absolute" : undefined,
      }}
      onLoad={(event) => {
        if (!current || attempt() !== current || lifetime.signal.aborted) return;
        if (event.size.width > 0 && event.size.height > 0) dimensions.set({ attempt: current, size: event.size });
        props.onLoad?.(event);
      }}
      onError={(event) => {
        if (!current || attempt() !== current || lifetime.signal.aborted) return;
        decodeFailure.set(current);
        props.onError?.(event);
      }}
    />;
  };
  const rowStyle = (): ViewStyle | undefined => {
    const current = size();
    if (!row?.ready() || !current) return undefined;
    const ratio = current.width / current.height;
    return { flexGrow: ratio, flexShrink: 1, flexBasis: 0, minWidth: 128 * ratio, maxWidth: Math.min(current.width, 480 * ratio), margin: 0, marginEnd: 0 };
  };
  const label = () => <MediaLabel {...props} source={source()} name={name()} state={failed() ? "failed" : active() ? "loading" : undefined} />;
  return () => documentMode()
    ? failed() ? label() : !attempt() && !source() ? <AltImage {...props} /> : image(attempt())
    : <View testID={part(props.testID, "media")} ref={galleryKey.set}
        class={`relative self-start max-w-full ${drawn() ? "my-1 me-1 max-w-[30rem]" : ""}`} style={rowStyle()}>
        {!drawn() && label()}
        {src() && !failed() && (
          gallery()
            ? <View ref={trigger.set} style={drawn() ? undefined : { position: "absolute", visibility: "hidden" }}>
                <Button testID={drawn() ? part(props.testID, "gallery") : undefined} variant="ghost"
                  class="h-auto max-w-full overflow-hidden rounded-lg bg-muted/10 p-0 cursor-zoom-in focus-visible:bg-interactive-hover"
                  accessibilityLabel={name()} onPress={openGallery}>{image(attempt())}</Button>
              </View>
            : image(attempt())
        )}
      </View>;
}

export function MarkdownPicture(props: ContainerProps) {
  const inherited = Media();
  const media = () => props.media ?? inherited();
  const sources = signal<readonly Accessor<PictureCandidate | undefined>[]>([]);
  return (
    <Media.Provider value={media}>
      <Picture.Provider value={{
        near: () => props.near,
        matchesMedia: () => props.matchesMedia,
        current: () => sources().map((read) => read()).find(Boolean),
        add: (read) => {
          sources.update((previous) => [...previous, read]);
          return () => sources.update((previous) => previous.filter((entry) => entry !== read));
        },
      }}>
        <View testID={part(props.testID, "picture")} class={`self-start max-w-full ${props.className ?? ""}`}
          style={{ ...props.style, direction: directionStyle(props.dir) ?? props.style?.direction }} accessibilityLabel={props["aria-label"]}>
          {props.children}
        </View>
      </Picture.Provider>
    </Media.Provider>
  );
}

export function MarkdownSource(props: MarkdownSourceProps) {
  const inherited = Media();
  const picture = Picture();
  const media = () => props.environment ?? inherited();
  const scheme = () => media()?.documentAssets?.colorScheme;
  const active = computed(() => {
    if (media()?.mode !== "document" || (props.near ?? picture?.near()) === false) return false;
    const query = props.media;
    if (!query) return true;
    const colorScheme = scheme();
    const themed = colorScheme ? query.replace(/\(\s*prefers-color-scheme\s*:\s*(light|dark)\s*\)/gi,
      (_, value: string) => value.toLowerCase() === colorScheme ? "(min-width: 0px)" : "(max-width: -1px)") : query;
    return (props.matchesMedia ?? picture?.matchesMedia())?.(themed) ?? matchesSizeQuery(themed, colorScheme);
  });
  const resolved = useSrcSet(useConnectedOwner(media), () => props.srcSet, active);
  const candidate = () => {
    const candidates = resolved();
    return candidates?.length ? {
      candidates, width: numericDimension(props.width), height: numericDimension(props.height), sizes: props.sizes,
    } : undefined;
  };
  if (picture) cleanup(picture.add(candidate));
  return null;
}

type Playback = {
  owner: MarkdownMediaOwner | undefined;
  source: string;
  runtimeSignal?: AbortSignal;
  rawUrl?: string;
  lastRetry: number;
  resume?: { time: number; playing: boolean };
  time: number;
};

export function MarkdownVideo(props: MarkdownVideoProps) {
  const inherited = Media();
  const media = () => props.media ?? inherited();
  const owner = useConnectedOwner(media);
  const source = computed(() => sourceOf(props));
  bindCopySource(props, source);
  const remote = () => remoteSource(source());
  const assistant = () => media()?.mode === "assistant";
  const active = computed(() => Boolean(media() && !remote() && !props.linked && (!assistant() || media()?.settled && props.near !== false)));
  const loaded = useSource(owner, source, active, true);
  const playback = computed<Playback>(() => ({
    owner: owner(), source: source(), lastRetry: Number.NEGATIVE_INFINITY,
    runtimeSignal: props.runtimeVideoSignal, rawUrl: props.runtimeRawVideoUrl,
    time: 0,
  }));
  const ready = signal<{ run: Playback; url: string; size: Size } | null>(null);
  const recovered = signal<{ run: ReturnType<typeof playback>; url?: string } | null>(null);
  const started = signal<ReturnType<typeof playback> | null>(null);
  const playing = signal<ReturnType<typeof playback> | null>(null);
  const ref = signal<VideoRef | null>(null);
  const lifetime = new AbortController();
  cleanup(() => lifetime.abort());
  const name = () => props.title || markdownMediaFilename(source());
  const src = computed(() => {
    const recovery = recovered();
    if (recovery && recovery.run === playback()) return recovery.url;
    if (remote()) return source().startsWith("//") ? `https:${source()}` : source();
    const result = loaded();
    return result && result.current === owner() && result.value === source() && !result.current.signal.aborted ? result.url : undefined;
  });
  const deferRemote = () => remote() && media()?.mode !== "document" && started() !== playback();
  const showPlayer = () => Boolean(src() && (remote() || !assistant() || ready()?.run === playback() && ready()?.url === src()));

  effect(() => {
    const run = playback();
    const connection = run.runtimeSignal;
    if (!connection) return;
    const disconnect = () => recovered.set({ run });
    if (connection.aborted) {
      disconnect();
      return;
    }
    connection.addEventListener("abort", disconnect, { once: true });
    return () => connection.removeEventListener("abort", disconnect);
  });
  effect(() => {
    const current = owner();
    const value = source();
    if (current && value && !remoteSource(value) && !incomplete(value) && safeSource(value)) return current.register?.(value);
  });

  const retry = (run: Playback, url: string, event: Parameters<NonNullable<NativeVideoProps["onError"]>>[0]) => {
    if (run !== playback() || src() !== url || lifetime.signal.aborted) return;
    const connection = run.runtimeSignal ?? run.owner?.signal;
    const request = connection ? AbortSignal.any([connection, lifetime.signal]) : lifetime.signal;
    const refresh = props.refreshVideoUrl;
    const isRemote = remote();
    if (request.aborted) return;
    if (Date.now() - run.lastRetry < 10_000 || (isRemote ? !refresh || !connection || !isRuntimeVideo(run.source, run.rawUrl) : !run.owner)) {
      recovered.set({ run });
      props.onError?.(event);
      return;
    }
    run.lastRetry = Date.now();
    run.resume = { time: run.time, playing: playing() === run };
    const pending = async () => isRemote
      ? refresh?.(run.source, request)
      : run.owner?.resolve(run.source, { video: true, refresh: true, signal: request });
    const current = () => !request.aborted && run === playback() && (!isRemote || refresh === props.refreshVideoUrl);
    void pending().then((next) => {
      if (current()) recovered.set({ run, url: next && safeSource(next) ? next : undefined });
    }, () => {
      if (current()) recovered.set({ run });
    });
    props.onError?.(event);
  };

  const player = (url: string) => {
    const run = playback();
    const dimensions = () => ready()?.run === run && ready()?.url === url ? ready()?.size : undefined;
    return <Video testID={showPlayer() ? part(props.testID, "video") : undefined}
      ref={ref.set} src={url} controls paused={playing() !== run}
      accessibilityLabel={props["aria-label"] ?? name()} accessibilityElementsHidden={!showPlayer()}
      class={`max-w-full ${props.className ?? ""}`} style={{
        width: dimensions()?.width || 300,
        aspectRatio: (dimensions()?.width || 300) / (dimensions()?.height || 150),
        ...props.style,
        direction: directionStyle(props.dir) ?? props.style?.direction,
        position: showPlayer() ? undefined : "absolute",
        visibility: showPlayer() ? undefined : "hidden",
      }}
      onProgress={(event) => { run.time = event.currentTime; }}
      onLoad={(event) => {
        if (src() !== url || run !== playback() || lifetime.signal.aborted) return;
        if (ready()?.run !== run || ready()?.url !== url) ready.set({ run, url, size: event.size });
        const saved = run.resume;
        if (saved) {
          run.resume = undefined;
          ref()?.seek(saved.time);
          if (saved.playing) playing.set(run);
        }
        props.onLoadedMetadata?.(event);
      }}
      onError={(event) => retry(run, url, event)} />;
  };
  const drawPlayer = () => {
    const url = (recovered()?.run === playback() ? recovered()?.url : src());
    return url ? player(url) : null;
  };

  return () => {
    const value = source();
    if (!value || incomplete(value)) return null;
    if (props.linked) return <MediaLabel {...props} source={value} name={name()} />;
    return (
      <View testID={part(props.testID, "media")} class="relative self-start max-w-full">
        {!showPlayer() && <MediaLabel {...props} source={value} name={name()} />}
        {src() && deferRemote() ? (
          <View testID={part(props.testID, "video")} role="button" accessibilityLabel={name()}
            class={`w-[300px] h-[150px] max-w-full items-center justify-center bg-muted/10 focus-visible:bg-interactive-hover ${props.className ?? ""}`}
            onPress={() => {
              const run = playback();
              playing.set(run);
              started.set(run);
            }}>
            <Icon name="play" class="size-5" />
          </View>
        ) : drawPlayer()}
      </View>
    );
  };
}

export function MarkdownParagraph(props: ContainerProps) {
  const inherited = Media();
  const media = () => props.media ?? inherited();
  const sizes = signal(new Map<symbol, Size>());
  const nodes = computed(() => props.node?.children.filter((child) => child.type !== "text" || child.value.trim()) ?? []);
  const ready = computed(() => media()?.mode === "assistant" && nodes().length > 1 && sizes().size === nodes().length
    && nodes().every((child) => child.type === "element" && child.tagName === "img"));
  const bareVideo = () => {
    if (media()?.mode !== "document" || nodes().length !== 1) return undefined;
    const [node] = nodes();
    if (node.type !== "element" || node.tagName !== "a" || node.children.length !== 1) return undefined;
    const [child] = node.children;
    return child.type === "text" && child.value === node.properties.href && isBareVideoUrl(child.value) ? child.value : undefined;
  };
  const maxWidth = () => {
    if (!ready()) return props.style?.maxWidth;
    const known = [...sizes().values()];
    const ratioSum = known.reduce((sum, size) => sum + size.width / size.height, 0);
    return Math.min(480, ...known.map((size) => size.height)) * ratioSum + (known.length - 1) * 8;
  };
  return (
    <Media.Provider value={media}>
      <Row.Provider value={{ ready, report: (key, size) => {
        untracked(() => sizes.set(new Map(sizes()).set(key, size)));
        return () => untracked(() => {
          const next = new Map(sizes());
          next.delete(key);
          sizes.set(next);
        });
      } }}>
        <View testID={part(props.testID, "paragraph")} class={`flex-row flex-wrap items-start ${props.className ?? ""}`}
          accessibilityLabel={props["aria-label"]} style={{
            ...props.style, direction: directionStyle(props.dir) ?? props.style?.direction,
            gap: ready() ? 8 : props.style?.gap, maxWidth: maxWidth(),
          }}>
          {bareVideo() ? <MarkdownVideo {...props} src={bareVideo()} /> : props.children}
        </View>
      </Row.Provider>
    </Media.Provider>
  );
}
