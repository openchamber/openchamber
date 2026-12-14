import { useLayoutEffect, useRef, useState } from "react";
import type { PinchEvent, Point, Size, WheelEvent } from "nsh";

import { wheelZoomFactor } from "@/components/views/files/previews/imageZoom";
import {
  PDF_PAGE_GAP_PX, clampPdfZoom, pageAtY, pageCssWidth, pageDisplayHeight, pdfZoomCeiling,
} from "@/components/views/files/previews/pdfZoom";

export type PdfZoomScroller = {
  viewport: () => Size;
  offset: () => Point;
  pageLeft: (width: number) => number;
  scrollTo: (point: Point) => void;
};

type PendingZoom = { scroller: PdfZoomScroller; zoom: number; offset: Point };

function pageTop(sizes: readonly Size[], index: number, width: number): number {
  let top = PDF_PAGE_GAP_PX;
  for (let page = 0; page < index; page++) top += pageDisplayHeight(sizes[page], width) + PDF_PAGE_GAP_PX;
  return top;
}

export function usePdfZoom(scroller: PdfZoomScroller | null, sizes: readonly Size[] | null, fitWidth: number) {
  const [zoom, setZoom] = useState(1);
  const pending = useRef<PendingZoom | null>(null);
  const referenceWidth = pageCssWidth(sizes?.[0]?.width ?? 0);
  const ceiling = pdfZoomCeiling(referenceWidth, fitWidth);
  const shownZoom = clampPdfZoom(zoom, ceiling);
  const pageWidth = fitWidth * shownZoom;

  const pendingForScroller = () => pending.current?.scroller === scroller ? pending.current : null;
  const activeZoom = () => pendingForScroller()?.zoom ?? shownZoom;

  const zoomAt = (nextZoom: number, point: Point): boolean => {
    if (!scroller || !sizes || fitWidth <= 0 || !Number.isFinite(nextZoom)) return false;
    const currentZoom = activeZoom();
    const clamped = clampPdfZoom(nextZoom, ceiling);
    if (clamped === currentZoom) return false;
    const currentWidth = fitWidth * currentZoom;
    const nextWidth = fitWidth * clamped;
    const current = pendingForScroller()?.offset ?? scroller.offset();
    const contentY = current.y + point.y;
    const page = pageAtY(sizes, currentWidth, contentY - PDF_PAGE_GAP_PX);
    if (!page) return false;

    const ratio = nextWidth / currentWidth;
    const localX = current.x + point.x - scroller.pageLeft(currentWidth);
    const localY = contentY - pageTop(sizes, page.index, currentWidth);
    pending.current = {
      scroller,
      zoom: clamped,
      offset: {
        x: Math.max(0, scroller.pageLeft(nextWidth) + localX * ratio - point.x),
        y: Math.max(0, pageTop(sizes, page.index, nextWidth) + localY * ratio - point.y),
      },
    };
    setZoom(clamped);
    return true;
  };

  const zoomAtCenter = (nextZoom: number) => {
    if (!scroller) return;
    const { width, height } = scroller.viewport();
    zoomAt(nextZoom, { x: width / 2, y: height / 2 });
  };

  useLayoutEffect(() => {
    const next = pending.current;
    if (!next) return;
    pending.current = null;
    if (next.scroller === scroller && next.zoom === shownZoom) next.scroller.scrollTo(next.offset);
  });

  const onWheel = (event: WheelEvent): boolean => {
    if (!event.modifiers.control && !event.modifiers.platform) return false;
    zoomAt(activeZoom() * wheelZoomFactor(event.delta.y, event.deltaMode === "lines" ? 1 : 0), event.position);
    return true;
  };

  const onPinch = (event: PinchEvent) => {
    if (event.phase === "move" && event.delta > -1) zoomAt(activeZoom() * (1 + event.delta), event.position);
  };

  return { zoom: shownZoom, pageWidth, referenceWidth, ceiling, zoomAtCenter, onWheel, onPinch };
}
