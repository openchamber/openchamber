import { cleanup, computed, effect, Image, Scroll, signal, Text, untracked, View, windowSize } from "nsh";

import type { PopupImageSource, ToolPopupContent } from "@/components/chat/message/types";
import { runBackgroundNetworkTask } from "@/lib/background-network";

import { t } from "../lib/i18n";
import { ContextMenu, ContextMenuItem } from "./context-menu";
import { Icon } from "./icon";
import { createPictureBytes } from "./picture-bytes";
import { rem } from "./root-size";
import type { ToolOutputDialog, ToolOutputDialogProps } from "./tool-output-dialog";
import { TooltipContent } from "./tooltip";
import { WorkStatusPopupRegion } from "./work-status-popup-region";
import { WorkStatusRow } from "./work-status-primitives";
import { registerWorkStatusPopup } from "./work-status-toggles";
import { WorkStatusTouch } from "./work-status-touch";

export type WorkStatusPicture = PopupImageSource & { messageId: string };

export type WorkStatusGallery = {
  owner: string;
  count: number;
  expanded: boolean;
  failed: boolean;
  pictures: readonly WorkStatusPicture[];
  toggle: () => void;
  refresh: () => void;
  onReveal: (messageId: string) => void;
  downloadImage?: ToolOutputDialogProps["downloadImage"];
  Viewer: typeof ToolOutputDialog;
};

type Tile = { picture: WorkStatusPicture; index: number };

const WRAP_SLACK = 0.02;

export function pictureGrid(width: number, count: number, sizes: { wide: number; gap: number }) {
  const wide = width >= sizes.wide;
  const columns = wide ? 4 : 3;
  const side = Math.max(0, (width - sizes.gap * (columns - 1)) / columns);
  const step = side + sizes.gap;
  const content = Math.max(0, Math.ceil(count / columns) * step - sizes.gap);
  const height = Math.min(content, wide ? width * 0.75 - 1 : width);
  const shows = (index: number, offset: number) => {
    const top = Math.floor(index / columns) * step;
    return side > 0 && top < offset + height && top + side > offset;
  };
  return { side, height, shows };
}

export function createWorkStatusImages(props: { gallery: () => WorkStatusGallery | undefined; testID?: string }) {
  const touch = WorkStatusTouch();
  const width = signal(0);
  const offset = signal(0);
  const popup = signal<ToolPopupContent | null>(null);
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const pictures = computed(() => (props.gallery()?.expanded ? props.gallery()?.pictures ?? [] : []));
  const grid = computed(() => pictureGrid(width(), pictures().length, { wide: rem(17), gap: rem(0.25) }));
  const shown = computed(() => pictures().filter((_picture, index) => grid().shows(index, offset())));
  const bytes = createPictureBytes(shown, runBackgroundNetworkTask);

  const owner = computed(() => props.gallery()?.owner);
  effect(() => {
    void owner();
    untracked(() => popup.set(null));
  });
  effect(() => {
    if (pictures().length === 0) offset.set(0);
  });

  const viewerRegion = registerWorkStatusPopup(() => popup()?.open === true);
  effect(() => {
    const { width: across, height: down } = windowSize();
    viewerRegion.setBounds({ origin: { x: 0, y: 0 }, size: { width: across, height: down } });
  });
  cleanup(viewerRegion.remove);

  const nameOf = ({ picture, index }: Tile) => picture.filename || t("chat.imageViewer.untitled", { number: index + 1 });
  const open = (tile: Tile) => {
    const title = nameOf(tile);
    popup.set({ open: true, title, content: "", image: { ...tile.picture, gallery: [...untracked(pictures)], index: tile.index } });
  };

  const thumbnail = (url: string) => {
    if (bytes.failed(url)) return <Icon name="image" class="size-5 text-muted-foreground" />;
    const src = bytes.src(url);
    return src ? <Image src={src} accessibilityElementsHidden class="h-full w-full object-cover" /> : null;
  };

  const tileView = (tile: () => Tile) => {
    const menuOpen = signal(false);
    return (
      <ContextMenu
        open={menuOpen()}
        onOpenChange={(next) => menuOpen.set(next)}
        trigger={(
          <View
            testID={part(`image-${tile().index}`)}
            role="button"
            accessibilityLabel={nameOf(tile())}
            tooltip={touch ? undefined : <TooltipContent side="top" sideOffset={4}><Text>{nameOf(tile())}</Text></TooltipContent>}
            onPress={() => open(untracked(tile))}
            class="items-center justify-center overflow-hidden rounded-md bg-oc-tile hover:opacity-80 focus-visible:opacity-80"
            style={{ width: grid().side - WRAP_SLACK, height: grid().side }}
          >
            {() => thumbnail(tile().picture.url)}
          </View>
        )}
      >
        <WorkStatusPopupRegion active={menuOpen()}>
          <ContextMenuItem
            testID={part(`image-${tile().index}-reveal`)}
            onSelect={() => untracked(props.gallery)?.onReveal(untracked(tile).picture.messageId)}
          >
            <Text>{t("chat.workStatus.pinned.reveal")}</Text>
          </ContextMenuItem>
        </WorkStatusPopupRegion>
      </ContextMenu>
    );
  };

  const rows = () => {
    const gallery = props.gallery();
    if (!gallery || gallery.count === 0) return null;
    const { expanded, failed, count } = gallery;
    return (
      <>
        <WorkStatusRow
          testID={part("images")}
          icon={expanded ? "arrow-down-s" : "arrow-right-s"}
          expanded={expanded}
          onClick={gallery.toggle}
          label={`${t("settings.layout.chat.section.images")} · ${count}`}
        />
        {expanded && failed ? <WorkStatusRow testID={part("images-retry")} label={t("common.image.retry")} onClick={gallery.refresh} /> : null}
        {expanded && !failed && pictures().length === 0 ? <WorkStatusRow testID={part("images-loading")} muted label={t("common.loading")} /> : null}
        {expanded && pictures().length > 0 ? (
          <View class="mx-2 my-1" onLayout={({ bounds }) => width.set(bounds.size.width)}>
            <Scroll testID={part("images-grid")} class="w-full" style={{ height: grid().height }} onScroll={(event) => offset.set(event.offset.y)}>
              <View class="w-full flex-row flex-wrap gap-1">
                <Each of={pictures().map((picture, index) => ({ picture, index }))} key={({ picture }) => picture.url}>
                  {(tile) => tileView(tile)}
                </Each>
              </View>
            </Scroll>
          </View>
        ) : null}
      </>
    );
  };

  const viewerView = computed(() => props.gallery()?.Viewer);
  const viewer = () => {
    const shownPopup = popup();
    const Viewer = viewerView();
    return shownPopup && Viewer && (
      <Viewer
        testID={part("image-viewer")}
        popup={shownPopup}
        isMobile={touch}
        downloadImage={props.gallery()?.downloadImage}
        onOpenChange={(next) => popup.update((now) => now && { ...now, open: next })}
      />
    );
  };

  return { rows, viewer, present: () => (props.gallery()?.count ?? 0) > 0 };
}
