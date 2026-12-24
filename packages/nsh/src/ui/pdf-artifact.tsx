import { cleanup, computed, signal, Text, View, WebView } from "nsh";
import type { JSX, ScrollRef } from "nsh";

import { formatArtifactSize } from "@/components/views/files/previews/artifactMeta";
import type { OpenedPdf, PdfDocument } from "@/components/views/files/previews/pdfjs";
import {
  PDF_PAGE_GAP_PX,
  clampPdfZoom,
  pageAtY,
  pageCssWidth,
  pageDisplayHeight,
  pdfZoomCeiling,
  stepPdfZoom,
} from "@/components/views/files/previews/pdfZoom";

import { t } from "../lib/i18n";
import { ArtifactMetaBar } from "./artifact-meta-bar";
import { Button } from "./button";
import { Icon } from "./icon";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Tooltip as ButtonTooltip } from "./tooltip";
import { ownHostOnly } from "./webview-hosts";

type OpenPdf = (url: string) => Promise<OpenedPdf>;

type PageSize = { width: number; height: number };

type PagesState =
  | { status: "loading" }
  | { status: "failed"; unreadable: boolean }
  | { status: "ready"; doc: PdfDocument; sizes: PageSize[] };

export type PdfArtifactProps = {
  src: string;
  name: string;
  sizeBytes: number | null;
  download?: JSX.Element;
  openPdf?: OpenPdf;
  pdfViewerEnabled?: boolean;
  testID?: string;
};

type PdfPagesProps = {
  src: string;
  name: string;
  sizeBytes: number | null;
  download?: JSX.Element;
  openPdf?: OpenPdf;
  testID?: string;
};

const UNREADABLE_PDF_ERRORS = new Set(["InvalidPDFException", "PasswordException"]);

const part = (testID: string | undefined, suffix: string) => (testID ? `${testID}-${suffix}` : undefined);

function PdfPageBox(props: { size: PageSize; width: number; label: string; testID?: string }) {
  return (
    <View
      testID={props.testID}
      role="image"
      accessibilityLabel={props.label}
      class="shrink-0 bg-white"
      style={{ width: props.width, height: pageDisplayHeight(props.size, props.width) }}
    />
  );
}

function PdfPages(props: PdfPagesProps) {
  const state = signal<PagesState>({ status: "loading" });
  const fitWidth = signal(0);
  const viewportHeight = signal(0);
  const zoom = signal(1);
  let scrollTop = 0;
  let scroller: ScrollRef | null = null;

  let cancelled = false;
  let opened: OpenedPdf | null = null;
  cleanup(() => {
    cancelled = true;
    void opened?.destroy();
  });
  void (async () => {
    try {
      if (!props.openPdf) throw new Error("no PDF reader");
      opened = await props.openPdf(props.src);
      if (cancelled) {
        void opened.destroy();
        return;
      }
      const doc = await opened.promise;
      const pageNumbers = Array.from({ length: doc.numPages }, (_, index) => index + 1);
      const sizes = await Promise.all(
        pageNumbers.map(async (number): Promise<PageSize> => {
          const viewport = (await doc.getPage(number)).getViewport({ scale: 1 });
          return { width: viewport.width, height: viewport.height };
        }),
      );
      if (!cancelled) state.set({ status: "ready", doc, sizes });
    } catch (error) {
      if (!cancelled) state.set({ status: "failed", unreadable: error instanceof Error && UNREADABLE_PDF_ERRORS.has(error.name) });
    }
  })();

  const sizes = computed(() => {
    const current = state();
    return current.status === "ready" ? current.sizes : null;
  });
  const referenceWidth = () => pageCssWidth(sizes()?.[0]?.width ?? 0);
  const ceiling = () => pdfZoomCeiling(referenceWidth(), fitWidth());
  const shownZoom = () => clampPdfZoom(zoom(), ceiling());
  const pageWidth = () => fitWidth() * shownZoom();

  const zoomAtCenter = (nextZoom: number) => {
    const pages = sizes();
    if (!scroller || !pages || fitWidth() <= 0) return;
    const clamped = clampPdfZoom(nextZoom, ceiling());
    if (clamped === shownZoom()) return;
    const width = pageWidth();
    const half = viewportHeight() / 2;
    const point = pageAtY(pages, width, scrollTop + half - PDF_PAGE_GAP_PX);
    if (!point) return;
    zoom.set(clamped);
    const nextWidth = fitWidth() * clamped;
    let pageTop = PDF_PAGE_GAP_PX;
    for (let index = 0; index < point.index; index += 1) pageTop += pageDisplayHeight(pages[index], nextWidth) + PDF_PAGE_GAP_PX;
    const ratio = width > 0 ? nextWidth / width : 1;
    scroller.scrollTo({ y: Math.max(0, pageTop + point.localY * ratio - half), animated: false });
  };

  const pages = () => {
    const count = sizes()?.length ?? null;
    return count === null
      ? ""
      : t(count === 1 ? "filesView.artifact.pdf.pagesSingle" : "filesView.artifact.pdf.pagesPlural", { pages: count });
  };
  const percent = () => (referenceWidth() > 0 && pageWidth() > 0 ? (pageWidth() / referenceWidth()) * 100 : 100);
  const unreadable = () => {
    const current = state();
    return current.status === "failed" && current.unreadable;
  };
  const controlsReady = () => sizes() !== null && fitWidth() > 0 && referenceWidth() > 0;

  return (
    <View testID={props.testID} class="flex h-full min-h-0 flex-col">
      <ArtifactMetaBar
        testID={part(props.testID, "meta")}
        items={[pages(), formatArtifactSize(props.sizeBytes)]}
        actions={
          <>
            <ButtonTooltip side="bottom" sideOffset={6} content={<Text>{t("filesView.artifact.pdf.zoomOut")}</Text>}>
              <Button
                testID={part(props.testID, "zoom-out")}
                variant="ghost"
                size="xs"
                accessibilityLabel={t("filesView.artifact.pdf.zoomOut")}
                disabled={!controlsReady() || shownZoom() <= 1}
                onPress={() => zoomAtCenter(stepPdfZoom(shownZoom(), -1, ceiling()))}
              >
                <Icon name="subtract" class="size-3.5" />
              </Button>
            </ButtonTooltip>
            <ButtonTooltip side="bottom" sideOffset={6} content={<Text>{t("filesView.artifact.pdf.actualTitle")}</Text>}>
              <Button
                testID={part(props.testID, "actual")}
                variant="ghost"
                size="xs"
                class="min-w-11 tabular-nums"
                accessibilityLabel={t("filesView.artifact.pdf.actualTitle")}
                disabled={!controlsReady() || referenceWidth() <= fitWidth()}
                onPress={() => zoomAtCenter(clampPdfZoom(fitWidth() > 0 ? referenceWidth() / fitWidth() : 1, ceiling()))}
                label={`${Math.round(percent())}%`}
              />
            </ButtonTooltip>
            <ButtonTooltip side="bottom" sideOffset={6} content={<Text>{t("filesView.artifact.pdf.zoomIn")}</Text>}>
              <Button
                testID={part(props.testID, "zoom-in")}
                variant="ghost"
                size="xs"
                accessibilityLabel={t("filesView.artifact.pdf.zoomIn")}
                disabled={!controlsReady() || shownZoom() >= ceiling()}
                onPress={() => zoomAtCenter(stepPdfZoom(shownZoom(), 1, ceiling()))}
              >
                <Icon name="add" class="size-3.5" />
              </Button>
            </ButtonTooltip>
            <ButtonTooltip side="bottom" sideOffset={6} content={<Text>{t("filesView.artifact.pdf.fitTitle")}</Text>}>
              <Button
                testID={part(props.testID, "fit")}
                variant="chip"
                size="xs"
                pressed={shownZoom() <= 1}
                accessibilityLabel={t("filesView.artifact.pdf.fitTitle")}
                onPress={() => zoomAtCenter(1)}
                label={t("filesView.artifact.pdf.fit")}
              />
            </ButtonTooltip>
          </>
        }
      />
      <If when={state().status !== "failed"} else={
        <View testID={part(props.testID, "failed")} class="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <Text testID={part(props.testID, "message")} class="max-w-md text-[16px] leading-[24px] text-muted-foreground">
            {t(unreadable() ? "filesView.artifact.pdf.loadFailed" : "filesView.error.readFileFailed")}
          </Text>
          {props.download}
        </View>
      }>
        <If when={state().status === "ready"} else={
          <View testID={part(props.testID, "loading")} class="flex items-center gap-2 p-3 text-muted-foreground">
            <Icon name="loader-4" class="size-4 animate-spin" />
            <Text class="text-[16px] leading-[24px]">{t("common.loading")}</Text>
          </View>
        }>
          <View
            class="min-h-0 flex-1"
            onLayout={({ bounds }) => {
              viewportHeight.set(bounds.size.height);
            }}
          >
            <ScrollableOverlay
              frameTestID={part(props.testID, "viewport")}
              ref={(ref) => {
                scroller = ref;
              }}
              onScroll={(event) => {
                scrollTop = event.offset.y;
                viewportHeight.set(event.size.height);
              }}
              outerClass="min-h-0 flex-1 bg-surface-background"
              contentClass="p-2"
            >
              <View class="w-full" onLayout={({ bounds }) => fitWidth.set(bounds.size.width)}>
                <View class="flex flex-col" style={{ gap: PDF_PAGE_GAP_PX, width: pageWidth() }}>
                  {pageWidth() > 0
                    ? (sizes() ?? []).map((size, index) => (
                        <PdfPageBox
                          testID={part(props.testID, `page-${index}`)}
                          size={size}
                          width={pageWidth()}
                          label={t("filesView.artifact.pdf.pageLabel", { page: index + 1, name: props.name })}
                        />
                      ))
                    : null}
                </View>
              </View>
            </ScrollableOverlay>
          </View>
        </If>
      </If>
    </View>
  );
}

export function PdfArtifact(props: PdfArtifactProps) {
  return () => {
    if (props.pdfViewerEnabled !== false) {
      return (
        <View testID={props.testID} class="h-full overflow-hidden bg-surface-background">
          <WebView testID={part(props.testID, "webview")} src={props.src} allowNavigation={ownHostOnly(props.src)} accessibilityLabel={props.name} class="h-full w-full" />
        </View>
      );
    }
    const src = props.src;
    return (
      <PdfPages
        testID={props.testID}
        src={src}
        name={props.name}
        sizeBytes={props.sizeBytes}
        download={props.download}
        openPdf={props.openPdf}
      />
    );
  };
}
