import { announce, batch, cleanup, computed, effect, Image, keymap, safeAreaInsets, signal, Text, untracked, View } from "nsh";
import type { Point } from "nsh";
import { Dialog } from "nsh/base";

import { exceedsPreviewLimits } from "@/components/chat/message/imagePreviewSource";
import {
  actualSizeView,
  clampOffset,
  clampScale,
  classifyDrag,
  dismissProgress,
  doubleTapView,
  fitView,
  frameCenterPoint,
  isAtFit,
  normalizeView,
  releaseDrag,
  resistScale,
  stepIndex,
  stepScale,
  zoomAround,
  zoomRange,
  type ImageView,
  type Size,
} from "@/components/chat/message/imageViewerMath";
import { stripHeight } from "@/components/chat/message/imagePreviewLayout";
import { registerBackLayer } from "@/lib/mobileBackLayers";
import { hasRightToLeftText } from "@/lib/i18n/textDirection";
import { pictureDisplayName, savedPictureName } from "@/lib/pictureActions";

import { registerCloseTab } from "../host/close-tab-place";
import { pictureLoader } from "../host/save-image";
import { canSharePictures, sharePicture } from "../host/share-picture";
import { direction, t } from "../lib/i18n";
import { Button } from "./button";
import { Checkerboard } from "./checkerboard";
import { cx } from "./class-names";
import { ContentLoadingState, ContentState } from "./content-state";
import { holdDialogOpen } from "./dialog/open-dialogs";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { downloadOf, galleryOf, openedIndex, type ImagePreviewProps } from "./image-preview-gallery";
import { ImagePreviewStrip, type StripFocus } from "./image-preview-strip";
import { imageViewerInput } from "./image-viewer-input";
import { createImageStage, createShift, type ImageStage } from "./image-viewer-stage";
import { fullWindowDialogTopInset, MOBILE_HEADER_BUTTON_CLASS, MOBILE_HEADER_CLASS, MOBILE_HEADER_HEIGHT, MOBILE_HEADER_TITLE_CLASS } from "./mobile-header/mobile-header";
import { toast } from "./toast";

const PAGE_GAP = 24;
const CHECKER_SQUARE = 12;
const EDGE_RESISTANCE = 0.3;
const CLOSE_TAB_PRIORITY = 2;
const CHROME_CLASS = "absolute inset-x-0 bg-background transition-opacity duration-150 ease-out motion-reduce:transition-none";
const HIDDEN_CLASS = "pointer-events-none opacity-0";
const SCREEN_READER_ONLY = "pointer-events-none absolute size-px overflow-hidden opacity-0";

type Drag = { kind: "undecided" | "page" | "dismiss" | "pan"; base: ImageView };
type Problem = "failed" | "too-large";

function HeaderButton(props: { icon: IconName; label: string; onPress: () => void; testID?: string }) {
  return (
    <View testID={props.testID} role="button" accessibilityLabel={props.label} class={MOBILE_HEADER_BUTTON_CLASS} onPress={() => props.onPress()}>
      <Icon name={props.icon} class="size-5" />
    </View>
  );
}

export function ImagePreviewPhone(props: ImagePreviewProps) {
  const insets = safeAreaInsets();
  const open = computed(() => props.popup.open);
  const image = computed(() => props.popup.image);
  const items = computed(() => galleryOf(image()));
  const { index, view, opens } = untracked(() => props.place);
  const chromeHidden = signal(false);
  const frame = signal<Size | null>(null);
  const sizes = signal<ReadonlyMap<string, Size>>(new Map());
  const problems = signal<ReadonlyMap<string, Problem>>(new Map());
  const attempt = signal(0);
  const stages = new Map<number, ImageStage>();
  let drag: Drag | null = null;
  let pinch: { base: ImageView; focal: Point } | null = null;
  let wheeling = false;
  let sharing = false;
  const pages = createShift();
  const backdrop = createShift();
  const part = (name: string) => props.testID && `${props.testID}-${name}`;

  const count = () => items().length;
  const item = () => items()[index()] ?? items()[0];
  const urlAt = (at: number) => items()[at]?.url ?? "";
  const naturalAt = (at: number) => sizes().get(urlAt(at)) ?? null;
  const natural = () => naturalAt(index());
  const problemAt = (at: number) => problems().get(urlAt(at)) ?? (exceedsPreviewLimits(items()[at]?.blob) ? "too-large" : undefined);
  const problem = () => problemAt(index());
  const labelOf = (at: number) => pictureDisplayName(items()[at]?.filename) ?? t("chat.imageViewer.untitled", { number: at + 1 });
  const title = () => labelOf(index());
  const titleSide = () => {
    const rtl = hasRightToLeftText(title().match(/\p{L}/u)?.[0] ?? "");
    return { writingDirection: rtl ? "rtl" : "ltr", textAlign: rtl ? "right" : "left" } as const;
  };
  const several = () => count() > 1;
  const topInset = () => fullWindowDialogTopInset(insets().top);

  const chromeInsets = (hidden: boolean) => ({
    top: hidden ? 0 : MOBILE_HEADER_HEIGHT + topInset(),
    right: 0,
    bottom: hidden || !several() ? 0 : stripHeight("phone") + insets().bottom,
    left: 0,
  });
  const fittedAt = (at: number): ImageView => {
    const size = naturalAt(at);
    const room = frame();
    return size && room ? fitView(size, room, chromeInsets(chromeHidden())) : { scale: 1, x: 0, y: 0 };
  };
  const fitted = () => fittedAt(index());
  const shown = () => view() ?? fitted();
  const range = () => zoomRange(fitted().scale);
  const atActualSize = () => natural() !== null && Math.abs(shown().scale - 1) < 0.001 && !isAtFit(shown().scale, fitted().scale);
  const showsActualSize = () => natural() !== null && fitted().scale < 0.999;
  const targetAt = (at: number) => (at === index() ? shown() : fittedAt(at));

  const stage = () => stages.get(index());
  const placed = () => {
    const size = natural();
    const room = frame();
    const current = stage();
    return size && room && current ? { size, room, stage: current, insets: chromeInsets(chromeHidden()), fit: fitted().scale } : null;
  };

  const commit = (next: ImageView | null, animate = false) => {
    const at = placed();
    if (!at) return;
    const target = !next || isAtFit(next.scale, at.fit) ? null : clampOffset(next, at.size, at.room, at.insets);
    const place = target ?? fitted();
    if (animate) at.stage.settle(place);
    else at.stage.show(place);
    view.set(target);
  };
  const zoomStep = (step: 1 | -1) => commit(zoomAround(shown(), stepScale(shown().scale, step, range()), { x: 0, y: 0 }));
  const toggleActualSize = () => {
    const at = placed();
    if (at) commit(atActualSize() ? null : actualSizeView(at.size, at.room, at.insets));
  };
  const select = (next: number) => {
    if (next === index() || !items()[next]) return;
    batch(() => {
      view.set(null);
      index.set(next);
      pages.place({ x: 0, y: 0 });
    });
  };
  const stepTo = (delta: number) => {
    const next = stepIndex(index(), delta, count());
    if (next !== null) select(next);
  };
  const close = () => props.onOpenChange(false);
  const back = () => untracked(() => {
    if (view() === null) {
      close();
      return;
    }
    chromeHidden.set(false);
    commit(null);
  });

  effect(() => {
    if (!open()) return;
    const source = image();
    if (!source) return;
    untracked(() => batch(() => {
      if (opens(source)) {
        index.set(openedIndex(source, galleryOf(source)));
        view.set(null);
      }
      drag = null;
      pinch = null;
      wheeling = false;
      chromeHidden.set(false);
      problems.set(new Map());
      pages.place({ x: 0, y: 0 });
      backdrop.place({ x: 0, y: 0 });
      for (const [at, each] of stages) each.show(targetAt(at));
    }));
  });
  effect(() => (open() ? holdDialogOpen() : undefined));
  effect(() => (open() ? registerCloseTab(close, CLOSE_TAB_PRIORITY) : undefined));
  effect(() => (open() ? registerBackLayer(back, close) : undefined));

  const onFrame = (next: Size) => {
    const before = frame();
    if (before && before.width === next.width && before.height === next.height) return;
    const size = natural();
    const rotated = before !== null && before.width > before.height !== next.width > next.height;
    batch(() => {
      if (size) view.set(rotated ? null : normalizeView(view(), size, next, chromeInsets(chromeHidden())));
      frame.set(next);
    });
  };

  const focalOf = (page: Point) => {
    const room = frame() ?? { width: 0, height: 0 };
    return frameCenterPoint(page, { left: insets().left, top: 0, ...room });
  };
  const startFrom = (): ImageView => {
    const base = shown();
    stage()?.show(base);
    return base;
  };
  const backdropAt = (pull: number) => 1 - dismissProgress(pull, frame()?.height ?? 0);
  const forward = (dx: number) => dx < 0 !== (direction() === "rtl");
  const hasNeighbour = (next: boolean) => stepIndex(index(), next ? 1 : -1, count()) !== null;
  const pageShift = (dx: number) => (hasNeighbour(forward(dx)) ? dx : dx * EDGE_RESISTANCE);

  const wheelFrom = () => {
    if (!wheeling) startFrom();
    wheeling = true;
  };

  const endPageDrag = (delta: Point, velocity: Point, cancelled: boolean, room: Size) => {
    const next = forward(delta.x);
    const from = pageShift(delta.x);
    const rtl = direction() === "rtl";
    const outcome = cancelled ? "return" : releaseDrag("page", delta, velocity, room, { previous: hasNeighbour(rtl), next: hasNeighbour(!rtl) });
    if (outcome === "return") {
      void pages.slide(from, 0);
      return;
    }
    const leaving = index();
    const target = stepIndex(leaving, next ? 1 : -1, count());
    void pages.slide(from, (room.width + PAGE_GAP) * Math.sign(delta.x)).then(() => {
      if (target !== null && index() === leaving && open()) select(target);
    });
  };

  const input = imageViewerInput({
    open,
    ignores: () => sharing,
    wheelZoom: (factor, at) => {
      wheelFrom();
      const now = placed();
      if (!now) return;
      const scale = clampScale(now.stage.view().scale * factor, range());
      now.stage.show(clampOffset(zoomAround(now.stage.view(), scale, focalOf(at)), now.size, now.room, now.insets));
    },
    wheelPan: (dx, dy) => {
      const now = placed();
      if (!now || (view() === null && !wheeling)) return;
      wheelFrom();
      const from = now.stage.view();
      now.stage.show(clampOffset({ ...from, x: from.x - dx, y: from.y - dy }, now.size, now.room, now.insets));
    },
    wheelEnd: () => {
      if (!wheeling) return;
      wheeling = false;
      commit(stage()?.view() ?? null);
    },
    pinchStart: (at) => {
      drag = null;
      pinch = natural() ? { base: startFrom(), focal: focalOf(at) } : null;
    },
    pinchMove: (ratio, at) => {
      const now = placed();
      if (!pinch || !now) return;
      const scale = resistScale(pinch.base.scale * ratio, range());
      const moved = zoomAround(pinch.base, scale, pinch.focal);
      const focal = focalOf(at);
      const next = { scale, x: moved.x + focal.x - pinch.focal.x, y: moved.y + focal.y - pinch.focal.y };
      now.stage.show(scale >= now.fit ? clampOffset(next, now.size, now.room, now.insets) : next);
    },
    pinchEnd: () => {
      if (pinch) commit(stage()?.view() ?? null, true);
      pinch = null;
    },
    dragStart: (afterPinch) => {
      if (afterPinch && view() === null) return false;
      drag = { kind: "undecided", base: startFrom() };
      return true;
    },
    dragMove: (delta) => {
      const room = frame();
      if (!drag || !room) return;
      if (drag.kind === "undecided") {
        const kind = classifyDrag(delta.x, delta.y, view() === null);
        if (kind && (kind !== "page" || several())) drag.kind = kind;
      }
      const now = placed();
      if (drag.kind === "pan" && now) {
        now.stage.show(clampOffset({ ...drag.base, x: drag.base.x + delta.x, y: drag.base.y + delta.y }, now.size, now.room, now.insets));
      } else if (drag.kind === "page") {
        pages.place({ x: pageShift(delta.x), y: 0 });
      } else if (drag.kind === "dismiss") {
        const pull = Math.max(0, delta.y);
        stage()?.show({ ...drag.base, x: drag.base.x + delta.x * EDGE_RESISTANCE, y: drag.base.y + pull });
        backdrop.place({ x: 0, y: 0, opacity: backdropAt(pull) });
      }
    },
    dragEnd: (delta, velocity, cancelled) => {
      const ended = drag;
      const room = frame();
      drag = null;
      if (!ended || !room) return;
      if (ended.kind === "pan") commit(stage()?.view() ?? null);
      else if (ended.kind === "page") endPageDrag(delta, velocity, cancelled, room);
      else if (ended.kind === "dismiss") {
        if (!cancelled && releaseDrag("dismiss", delta, velocity, room, { previous: false, next: false }) === "dismiss") {
          close();
          return;
        }
        stage()?.settle(ended.base);
        void backdrop.fade(backdropAt(Math.max(0, delta.y)), 1);
      }
    },
    tap: () => {
      const hidden = !chromeHidden();
      const now = placed();
      batch(() => {
        if (now) view.set(normalizeView(view(), now.size, now.room, chromeInsets(hidden)));
        chromeHidden.set(hidden);
      });
    },
    doubleTap: (at) => {
      const now = placed();
      if (!now) return;
      const base = startFrom();
      commit(view() ? null : doubleTapView(base, now.size, now.room, focalOf(at), now.insets, now.fit), true);
    },
  });

  const onLoad = (url: string, size: Size) => {
    if (size.width <= 0 || size.height <= 0) return;
    if (exceedsPreviewLimits(undefined, size)) problems.update((known) => new Map(known).set(url, "too-large"));
    else sizes.update((known) => new Map(known).set(url, { width: size.width, height: size.height }));
  };
  const retry = () => {
    problems.set(new Map());
    attempt.update((run) => run + 1);
  };

  const download = computed(() => downloadOf(item(), props.downloadImage));
  const save = () => {
    void download()?.().catch(() => toast.error(t("chat.image.downloadFailed")));
  };

  const shares = canSharePictures();
  const shareFile = signal<{ url: string; file: Promise<File>; ready: File | null } | null>(null);
  effect(() => {
    const current = item();
    const load = shares && open() && current ? pictureLoader(current) : null;
    if (!current || !load) {
      shareFile.set(null);
      return;
    }
    const { url, filename, mimeType } = current;
    const file = load().then((blob) => new File([blob], savedPictureName(filename, blob.type || mimeType || ""), { type: blob.type || mimeType || "" }));
    shareFile.set({ url, file, ready: null });
    file.then((ready) => {
      if (untracked(shareFile)?.file === file) shareFile.set({ url, file, ready });
    }, () => {});
  });
  const share = () => {
    const prepared = shareFile();
    if (!prepared) return;
    const failed = () => { toast.error(t("chat.imageViewer.share.failed")); };
    if (prepared.ready) {
      sharing = true;
      void sharePicture(prepared.ready).catch(failed).finally(() => { sharing = false; });
    }
    else void prepared.file.then(() => { toast.info(t("chat.imageViewer.share.ready")); }, failed);
  };

  const stripFocused = signal(false);
  let strip: StripFocus | undefined;
  effect(() => {
    if (!open() || !stripFocused()) return;
    const sideways = (toward: "left" | "right") => strip?.move((toward === "right") !== (direction() === "rtl") ? "next" : "previous");
    return keymap.bind({
      left: () => untracked(() => sideways("left")),
      right: () => untracked(() => sideways("right")),
      home: () => strip?.move("first"),
      end: () => strip?.move("last"),
    }, { when: "always", repeat: true });
  });

  const announcement = () => {
    if (problem()) return t(problem() === "failed" ? "common.image.loadFailed" : "chat.imageViewer.tooLarge");
    const zoomed = view();
    return zoomed
      ? t("chat.imageViewer.zoomLevel", { percent: `${Math.round(zoomed.scale * 100)}%` })
      : t("chat.imageViewer.position", { name: title(), position: index() + 1, count: count() });
  };

  const announced = computed(() => (open() ? announcement() : null));
  effect(() => {
    const message = announced();
    if (message) announce(message);
  });

  const mountedPages = computed(() => {
    const at = index();
    const around = natural() ? [at - 1, at, at + 1] : [at];
    return around.filter((each) => items()[each]);
  }, { equals: (before, after) => before.join() === after.join() });

  const page = (at: number) => {
    const own = createImageStage();
    stages.set(at, own);
    effect(() => own.follow(targetAt(at)));
    cleanup(() => { if (stages.get(at) === own) stages.delete(at); });
    const size = () => naturalAt(at);
    const box = () => size() ?? frame() ?? { width: 0, height: 0 };
    const room = () => frame() ?? { width: 0, height: 0 };
    return (
      <View
        class="absolute inset-y-0"
        style={{ width: room().width, left: (at - index()) * (room().width + PAGE_GAP) * (direction() === "rtl" ? -1 : 1) }}
        accessibilityElementsHidden={at !== index()}
      >
        {problemAt(at) ? null : (
          <View
            testID={at === index() ? part("picture") : undefined}
            class={cx("absolute", !size() && "opacity-0")}
            style={{ width: box().width, height: box().height, left: (room().width - box().width) / 2, top: (room().height - box().height) / 2, transform: own.transform }}
          >
            {size() ? <Checkerboard width={box().width * fittedAt(at).scale} height={box().height * fittedAt(at).scale} square={CHECKER_SQUARE} /> : null}
            {() => {
              attempt();
              const url = urlAt(at);
              return (
                <Image
                  testID={at === untracked(index) ? part("image") : undefined}
                  src={url}
                  role="image"
                  accessibilityLabel={untracked(() => labelOf(at))}
                  fadeDuration={0}
                  class="h-full w-full object-contain"
                  onLoad={({ size: loaded }) => onLoad(url, loaded)}
                  onError={() => problems.update((known) => new Map(known).set(url, "failed"))}
                />
              );
            }}
          </View>
        )}
      </View>
    );
  };

  return (
    <Dialog
      open={open()}
      animation="fade"
      accessibilityLabel={title()}
      closeOnEscape={false}
      closeOnBackdropPress={false}
      onCancel={back}
      onClose={() => props.onOpenChangeComplete?.(false)}
      onOpen={() => props.onOpenChangeComplete?.(true)}
      class="absolute inset-0"
    >
      <View testID={props.testID} class="flex-1 overflow-hidden text-foreground antialiased" style={{ paddingLeft: insets().left, paddingRight: insets().right }}>
        <View class="pointer-events-none absolute inset-0 bg-background" style={{ opacity: backdrop.style.opacity }} />
        <View testID={part("frame")} class="relative min-h-0 flex-1 overflow-hidden" onLayout={({ bounds }) => onFrame(bounds.size)} {...input}>
          <View class="absolute inset-0" style={{ transform: pages.style.transform }}>
            <Each of={mountedPages()} key={(at) => at}>{(at) => page(untracked(at))}</Each>
          </View>
          {!natural() && !problem() ? <ContentLoadingState label={t("common.image.loading")} class="pointer-events-none absolute inset-0" /> : null}
          {problem() ? (
            <ContentState
              testID={part("problem")}
              class="absolute inset-0"
              icon={<Icon name="image" class="size-10 text-muted-foreground" />}
              title={t(problem() === "failed" ? "common.image.loadFailed" : "chat.imageViewer.tooLarge")}
              actions={problem() === "failed" ? (
                <View onTouchStart={(event) => event.stopPropagation()}>
                  <Button testID={part("retry")} variant="outline" size="sm" onPress={retry}>
                    <Icon name="refresh" class="me-2 size-4" />
                    <Text>{t("common.image.retry")}</Text>
                  </Button>
                </View>
              ) : download() ? (
                <View onTouchStart={(event) => event.stopPropagation()}>
                  <Button variant="outline" size="sm" onPress={save}>
                    <Icon name="download" class="me-2 size-4" />
                    <Text>{t("chat.image.download")}</Text>
                  </Button>
                </View>
              ) : undefined}
            />
          ) : null}
        </View>

        <View
          testID={part("header")}
          class={cx(CHROME_CLASS, "top-0", chromeHidden() && HIDDEN_CLASS)}
          style={{ paddingTop: topInset(), paddingLeft: insets().left, paddingRight: insets().right }}
          accessibilityElementsHidden={chromeHidden()}
        >
          <View class={MOBILE_HEADER_CLASS}>
            <HeaderButton testID={part("close")} icon="close" label={t("chat.toolOutputDialog.image.closeAria")} onPress={close} />
            <View class="h-full min-w-0 flex-1 justify-center" {...input}>
              <Text testID={part("title")} class={cx(MOBILE_HEADER_TITLE_CLASS, "w-full truncate")} style={titleSide()}>{title()}</Text>
            </View>
            {showsActualSize() ? (
              <View
                testID={part("actual")}
                role="button"
                accessibilityLabel={t(atActualSize() ? "filesView.artifact.image.fitTitle" : "filesView.artifact.image.actualTitle")}
                accessibilityState={{ pressed: atActualSize() }}
                class={cx(MOBILE_HEADER_BUTTON_CLASS, atActualSize() && "bg-interactive-selection")}
                onPress={toggleActualSize}
              >
                <Text class={cx(MOBILE_HEADER_TITLE_CLASS, "tabular-nums", atActualSize() ? "text-interactive-selection-foreground" : "text-muted-foreground")}>1:1</Text>
              </View>
            ) : null}
            {download() ? <HeaderButton testID={part("download")} icon="download" label={t("chat.image.download")} onPress={save} /> : null}
            {shareFile() ? <HeaderButton testID={part("share")} icon="share" label={t("chat.imageViewer.share")} onPress={share} /> : null}
          </View>
        </View>

        {several() ? (
          <View
            testID={part("strip")}
            class={cx(CHROME_CLASS, "bottom-0", chromeHidden() && HIDDEN_CLASS)}
            style={{ paddingBottom: insets().bottom, paddingLeft: insets().left, paddingRight: insets().right }}
            accessibilityElementsHidden={chromeHidden()}
          >
            <ImagePreviewStrip
              testID={part("thumbnail")}
              variant="phone"
              items={items()}
              index={index()}
              room={frame()?.width ?? 0}
              labelOf={labelOf}
              onSelect={select}
              onFocusChange={(focused) => stripFocused.set(focused)}
              controls={(next) => { strip = next; }}
            />
          </View>
        ) : null}

        <View class={SCREEN_READER_ONLY}>
          {several() ? <View role="button" disabled={index() === 0} accessibilityLabel={t("chat.toolOutputDialog.image.previousAria")} onPress={() => stepTo(-1)} /> : null}
          {several() ? <View role="button" disabled={index() === count() - 1} accessibilityLabel={t("chat.toolOutputDialog.image.nextAria")} onPress={() => stepTo(1)} /> : null}
          <View role="button" disabled={!natural() || shown().scale >= range().max} accessibilityLabel={t("filesView.artifact.image.zoomIn")} onPress={() => zoomStep(1)} />
          <View role="button" disabled={!natural() || isAtFit(shown().scale, fitted().scale)} accessibilityLabel={t("filesView.artifact.image.zoomOut")} onPress={() => zoomStep(-1)} />
          <View role="button" disabled={!natural() || view() === null} accessibilityLabel={t("filesView.artifact.image.fitTitle")} onPress={() => commit(null)} />
        </View>
      </View>
    </Dialog>
  );
}
