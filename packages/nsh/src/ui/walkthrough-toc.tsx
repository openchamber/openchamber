import { computed, effect, signal, Text, View } from "nsh";
import type { ViewRef } from "nsh";
import { summarizeHunkFiles, walkthroughFileIdentity } from "@/lib/walkthrough/model";
import type { WalkthroughStopView, WalkthroughView } from "@/lib/walkthrough/model";
import type { WalkthroughChapterIcon } from "@/lib/walkthrough/types";

import { t } from "../lib/i18n";
import { cx } from "./class-names";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { ScrollableOverlay } from "./scrollable-overlay";

export type WalkthroughTocProps = {
  view: WalkthroughView;
  activeStopId: string | null;
  visitedStopIds: ReadonlySet<string>;
  reviewedPaths?: ReadonlySet<string>;
  totalFileCount?: number;
  onSelectStop: (stopId: string) => void;
  width?: number;
  changedPathName?: (path: string) => string;
  testID?: string;
};

const CHAPTER_ICONS = {
  bug: "bug",
  wrench: "tools",
  path: "compass-3",
  flask: "flask",
  doc: "file-text",
  gear: "settings-3",
} satisfies Record<WalkthroughChapterIcon, IconName>;

const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const UI_LABEL = "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

function TocStop(props: {
  stopView: WalkthroughStopView;
  isActive: boolean;
  isVisited: boolean;
  reviewedPaths?: ReadonlySet<string>;
  onSelect: () => void;
  page: boolean;
  pathName: (path: string) => string;
  testID?: string;
}) {
  const files = computed(() => summarizeHunkFiles(props.stopView.hunks));
  const allReviewed = () => {
    const list = files();
    return list.length > 0 && props.stopView.hunks.every((hunk) => props.reviewedPaths?.has(walkthroughFileIdentity(hunk)));
  };
  const done = () => allReviewed() || props.isVisited;
  const node = signal<ViewRef | null>(null);
  const filename = () => props.pathName(files()[0]?.path ?? "");
  const more = () => files().length > 1 ? t("walkthrough.toc.moreFiles", { count: files().length - 1 }) : "";
  const label = () => [
    done() && !props.isActive ? "" : String(props.stopView.position),
    props.stopView.stop.title,
    props.stopView.isStale ? t("walkthrough.stop.staleShort") : "",
    filename(),
    more(),
  ].filter(Boolean).join(" ");
  effect(() => {
    if (props.isActive) node()?.reveal({ vertical: "nearest", animated: false });
  });
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  return (
    <View
      testID={props.testID}
      ref={node.set}
      role="button"
      accessibilityLabel={label()}
      accessibilityState={{ current: props.isActive ? "step" : undefined }}
      onPress={props.onSelect}
      class={cx(
        "w-full gap-1 rounded px-2 transition-colors hover:bg-interactive-hover",
        FOCUS_FILL,
        props.page ? "min-h-11 justify-center py-2" : "py-1.5",
        props.isActive && "bg-interactive-selection text-interactive-selection-foreground",
      )}
    >
      <View class="flex-row items-center gap-2">
        <View
          testID={part("badge")}
          class={cx(
            MICRO,
            "h-4 min-w-4 shrink-0 flex-row items-center justify-center rounded-full px-1 tabular-nums",
            props.isActive
              ? "bg-interactive-selection-foreground/20"
              : done()
                ? "bg-status-success/15 text-status-success"
                : "bg-tile-inset text-muted-foreground",
          )}
        >
          {done() && !props.isActive ? <Icon name="check" class="size-2.5" /> : <Text>{String(props.stopView.position)}</Text>}
        </View>
        <Text class={cx("min-w-0 shrink truncate font-medium", props.page ? UI_LABEL : META, allReviewed() && !props.isActive && "text-muted-foreground")}>
          {props.stopView.stop.title}
        </Text>
        {props.stopView.isStale ? (
          <View accessibilityLabel={t("walkthrough.stop.staleShort")} role="image">
            <Icon name="error-warning" class="size-3 shrink-0 text-status-warning" />
          </View>
        ) : null}
      </View>
      {files().length > 0 ? (
        <View
          testID={part("files")}
          accessibilityHint={files().map((file) => file.path).join("\n")}
          class={cx("min-w-0 flex-row items-baseline gap-1.5 ps-6 text-muted-foreground", props.page ? META : MICRO, !props.page && files().length > 1 && "min-h-[1.125rem]")}
        >
          <Text class="min-w-0 shrink truncate font-mono" style={{ direction: "ltr" }}>
            {filename()}
          </Text>
          {files().length > 1 ? (
            <Text class="shrink-0">
              {"· "}
              {more()}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export function WalkthroughToc(props: WalkthroughTocProps) {
  const page = () => props.width === undefined;
  const reviewedCount = () => props.reviewedPaths?.size ?? 0;
  const pathName = (path: string) => props.changedPathName?.(path) ?? path.slice(path.lastIndexOf("/", path.length - 2) + 1);
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  const contents = () => (
    <ScrollableOverlay
      testID={part("scroll")}
      outerClass="min-h-0 flex-1"
      contentClass={page() ? "px-3 py-3" : "p-2"}
      disableHorizontal
    >
      {props.view.walkthrough.focus ? (
        <Text testID={part("focus")} class={cx("px-2 pb-3 pt-1 text-muted-foreground", page() ? UI_LABEL : META)}>
          {props.view.walkthrough.focus}
        </Text>
      ) : null}
      {reviewedCount() > 0 && (props.totalFileCount ?? 0) > 0 ? (
        <View testID={part("progress")} class={cx(MICRO, "flex-row items-center gap-1.5 px-2 pb-2.5 tabular-nums text-muted-foreground")}>
          <Icon name="checkbox-circle" class="size-3.5 shrink-0 text-status-success" />
          <Text>{t("diffView.reviewed.progress", { reviewed: reviewedCount(), total: props.totalFileCount ?? 0 })}</Text>
        </View>
      ) : null}
      {props.view.chapters.map(({ chapter, stops }) => (
        <View testID={part(`chapter-${chapter.id}`)} class="pb-3">
          <View
            role="header"
            class={cx(MICRO, "flex-row items-center gap-1.5 px-2 py-1 font-semibold uppercase tracking-wide text-muted-foreground")}
          >
            <Icon name={CHAPTER_ICONS[chapter.icon] ?? "file-text"} class="size-3 shrink-0" />
            <Text class="truncate">{chapter.title}</Text>
          </View>
          <View role="list" class="gap-0.5">
            {stops.map((stopView) => (
              <TocStop
                testID={part(`stop-${stopView.stop.id}`)}
                stopView={stopView}
                isActive={props.activeStopId === stopView.stop.id}
                isVisited={props.visitedStopIds.has(stopView.stop.id)}
                reviewedPaths={props.reviewedPaths}
                onSelect={() => props.onSelectStop(stopView.stop.id)}
                page={page()}
                pathName={pathName}
              />
            ))}
          </View>
        </View>
      ))}
      {props.view.uncoveredHunks.length > 0 ? (
        <Text testID={part("uncovered")} class={cx(MICRO, "mt-auto px-2 pt-3 text-muted-foreground")}>
          {t("walkthrough.toc.uncovered", { count: props.view.uncoveredHunks.length })}
        </Text>
      ) : null}
    </ScrollableOverlay>
  );

  return () =>
    page() ? (
      <View testID={props.testID} role="navigation" class="min-h-0 flex-1">
        {contents()}
      </View>
    ) : (
      <View testID={props.testID} role="navigation" class="shrink-0 border-e border-edge" style={{ width: props.width }}>
        {contents()}
      </View>
    );
}
