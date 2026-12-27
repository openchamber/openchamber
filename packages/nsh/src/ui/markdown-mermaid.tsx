import { Clipboard, Image, Scroll, Text, View, cleanup, computed, effect, signal, token, windowSize } from "nsh";
import type { GestureResponderEvent, JSX, Point, Size } from "nsh";

import type { MarkdownMermaid as ReactMarkdownMermaid } from "@/components/chat/markdown/MarkdownMermaid";
import type { MarkdownPresentation, MermaidControls } from "@/components/chat/markdown/MarkdownPresentationContext";
import type { MermaidRenderers } from "@/components/chat/markdown/mermaidRenderers";
import { useUIStore } from "@/stores/useUIStore";

import { touchType } from "../host/touch-type";
import { t } from "../lib/i18n";
import { ToolbarTooltipButton } from "./action-toolbar/action-toolbar";
import { cx } from "./class-names";

type Renderers = Pick<MermaidRenderers, "renderMermaidASCII" | "renderMermaidSVG">;
type ToolbarSlot = (buttons: (() => JSX.Element) | null) => void;
type Camera = Point & { scale: number };

const WHEELS_UP_AND_DOWN_SCROLL_AROUND = { activeOffsetX: 10 };

const keepsTheChatStill = () => {};

export type MarkdownMermaidProps = Parameters<typeof ReactMarkdownMermaid>[0] &
  Partial<Pick<MarkdownPresentation, "theme" | "purpose" | "onShowPopup">> & {
    mermaidControls?: Omit<MermaidControls, "toolbarSlot"> & { toolbarSlot?: ToolbarSlot | null };
    renderers?: Renderers | null;
    loadRenderers?: () => Promise<Renderers>;
    diagramNumber?: number;
    onDownloadSvg?: (svg: string, filename: string) => void;
    fill?: boolean;
    testID?: string;
  };

const PALETTE = {
  bg: "surface-elevated",
  fg: "surface-foreground",
  line: "surface-muted-foreground",
  accent: "primary-base",
  muted: "surface-muted-foreground",
  surface: "surface-muted",
  border: "interactive-border",
} as const;

const SCREEN = {
  bg: `var(--${PALETTE.bg})`,
  fg: `var(--${PALETTE.fg})`,
  line: `var(--${PALETTE.line})`,
  accent: `var(--${PALETTE.accent})`,
  muted: `var(--${PALETTE.muted})`,
  surface: `var(--${PALETTE.surface})`,
  border: `var(--${PALETTE.border})`,
  transparent: true,
  font: "system-ui, sans-serif",
};

const FIT: Camera = { x: 0, y: 0, scale: 1 };
const ZOOM_STEP = 1.25;
const COPY_FEEDBACK_MS = 2000;
let nextToolbarId = 0;

function resolvePalette(svg: string, theme?: MarkdownPresentation["theme"]) {
  const { surface, primary, interactive } = theme?.colors ?? {};
  const values = {
    [PALETTE.bg]: surface?.elevated ?? token(PALETTE.bg),
    [PALETTE.fg]: surface?.foreground ?? token(PALETTE.fg),
    [PALETTE.line]: surface?.mutedForeground ?? token(PALETTE.line),
    [PALETTE.accent]: primary?.base ?? token(PALETTE.accent),
    [PALETTE.surface]: surface?.muted ?? token(PALETTE.surface),
    [PALETTE.border]: interactive?.border ?? token(PALETTE.border),
  };
  for (const [name, color] of Object.entries(values)) svg = svg.replaceAll(`var(--${name})`, color);
  return svg;
}

function mixedColor(foreground: string, background: string, amount: number) {
  const channels = [1, 3, 5].map((offset) => {
    const from = Number.parseInt(background.slice(offset, offset + 2), 16);
    const to = Number.parseInt(foreground.slice(offset, offset + 2), 16);
    return Math.round(from + (to - from) * amount).toString(16).padStart(2, "0");
  });
  return `#${channels.join("")}`;
}

function imageSource(svg: string, theme?: MarkdownPresentation["theme"]) {
  const { surface, primary, interactive } = theme?.colors ?? {};
  const fg = surface?.foreground ?? token(PALETTE.fg);
  const bg = surface?.elevated ?? token(PALETTE.bg);
  const muted = surface?.mutedForeground ?? token(PALETTE.muted);
  const colors = {
    text: fg,
    "text-sec": muted,
    "text-muted": muted,
    "text-faint": mixedColor(fg, bg, 0.25),
    line: muted,
    arrow: primary?.base ?? token(PALETTE.accent),
    "node-fill": surface?.muted ?? token(PALETTE.surface),
    "node-stroke": interactive?.border ?? token(PALETTE.border),
    "group-fill": bg,
    "group-hdr": mixedColor(fg, bg, 0.05),
    "inner-stroke": mixedColor(fg, bg, 0.12),
    "key-badge": mixedColor(fg, bg, 0.10),
  };
  let drawable = resolvePalette(svg, theme).replace(/@import\s+url\([^)]*\);/g, "");
  for (const [name, color] of Object.entries(colors)) drawable = drawable.replaceAll(`var(--_${name})`, color);
  return `data:image/svg+xml,${encodeURIComponent(drawable)}`;
}

function pinch(event: GestureResponderEvent) {
  const [a, b] = event.nativeEvent.touches;
  if (!a || !b) return null;
  return {
    distance: Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY),
    x: (a.pageX + b.pageX) / 2,
    y: (a.pageY + b.pageY) / 2,
  };
}

export function MarkdownMermaid(props: MarkdownMermaidProps) {
  const source = computed(() => props.code.trimEnd());
  const loaded = signal<Renderers | null>(null);
  const mode = computed(() => useUIStore((state) => state.mermaidRenderingMode));
  const height = computed(() => {
    const rem = useUIStore((state) => state.fontSize) * 0.16;
    return Math.max(12 * rem, Math.min(24 * rem, windowSize().height * 0.7));
  });
  effect(() => {
    const load = props.loadRenderers;
    if (props.isIncomplete || props.renderers || loaded() || !load) return;
    let active = true;
    cleanup(() => { active = false; });
    void load().then((next) => {
      if (active) loaded.set(next);
    }, () => {});
  });

  const result = computed<{ svg?: string; ascii?: string }>(() => {
    const renderers = props.renderers ?? loaded();
    if (props.isIncomplete || !renderers) return {};
    try {
      if (mode() === "ascii") return { ascii: renderers.renderMermaidASCII(source()) };
      return { svg: renderers.renderMermaidSVG(source(), SCREEN) };
    } catch {
      return {};
    }
  });
  const svg = computed(() => result().svg);
  const text = computed(() => result().ascii || source());
  const image = computed(() => {
    const diagram = svg();
    return diagram ? imageSource(diagram, props.theme) : undefined;
  });
  const camera = signal(FIT);
  const viewport = signal<Size>({ width: 0, height: 0 });
  const copied = signal(false);
  const controls = () => props.mermaidControls;
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const toolbarId = ++nextToolbarId;
  const actionId = (name: string) => part(name) ?? `mermaid-${toolbarId}-${name}`;
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  cleanup(() => {
    disposed = true;
    clearTimeout(copyTimer);
  });

  const fit = () => camera.set(FIT);
  effect(() => {
    svg();
    viewport();
    props.purpose;
    fit();
  });
  const resize = (size: Size) => {
    const previous = viewport();
    if (previous.width !== size.width || previous.height !== size.height) viewport.set(size);
  };
  const zoom = (factor: number, at?: Point) => {
    const current = camera();
    const { width, height } = viewport();
    const x = at ? Math.min(width, Math.max(at.x, 0)) - width / 2 : 0;
    const y = at ? Math.min(height, Math.max(at.y, 0)) - height / 2 : 0;
    const scale = Math.min(12, Math.max(0.5, current.scale * factor));
    const ratio = scale / current.scale;
    camera.set({ x: x + (current.x - x) * ratio, y: y + (current.y - y) * ratio, scale });
  };

  let last: Point | undefined;
  let start: Point | undefined;
  let previousPinch: ReturnType<typeof pinch> = null;
  let suppressUntil = 0;
  const begin = (event: GestureResponderEvent) => {
    const { touches, pageX, pageY } = event.nativeEvent;
    if (touches.length === 1) {
      start = { x: pageX, y: pageY };
      last = start;
      previousPinch = null;
      suppressUntil = 0;
    } else {
      previousPinch = pinch(event);
      last = undefined;
      suppressUntil = Infinity;
    }
  };
  const move = (event: GestureResponderEvent) => {
    const nextPinch = pinch(event);
    const { pageX, pageY, locationX, locationY } = event.nativeEvent;
    if (nextPinch && previousPinch && previousPinch.distance > 0) {
      zoom(nextPinch.distance / previousPinch.distance, {
        x: nextPinch.x - pageX + locationX,
        y: nextPinch.y - pageY + locationY,
      });
    } else if (last && start) {
      const current = camera();
      camera.set({ ...current, x: current.x + pageX - last.x, y: current.y + pageY - last.y });
      if (Math.hypot(pageX - start.x, pageY - start.y) > 3) suppressUntil = Infinity;
      last = { x: pageX, y: pageY };
    }
    previousPinch = nextPinch;
  };
  const end = (event: GestureResponderEvent) => {
    previousPinch = pinch(event);
    last = undefined;
    start = undefined;
    if (!event.nativeEvent.touches.length && suppressUntil === Infinity) suppressUntil = Date.now() + 400;
  };
  const preview = () => {
    if (Date.now() < suppressUntil) {
      suppressUntil = 0;
      return;
    }
    const code = source();
    if (props.purpose || !code) return;
    const filename = `${t("layout.mainTab.diagram")} ${props.diagramNumber ?? 0}`;
    props.onShowPopup?.({
      open: true,
      title: filename,
      content: "",
      metadata: { tool: "mermaid-preview", filename },
      mermaid: { source: code, url: `data:text/plain;charset=utf-8,${encodeURIComponent(code)}`, filename },
    });
  };
  const copy = async () => {
    const status = await Clipboard.writeText(svg() ? source() : text()).catch(() => "failed");
    if (disposed || status === "failed") return;
    copied.set(true);
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => copied.set(false), COPY_FEEDBACK_MS);
  };
  const download = () => {
    const value = svg();
    if (value) props.onDownloadSvg?.(resolvePalette(value, props.theme), "diagram.svg");
  };
  const panZoom = () => Boolean(svg() && controls()?.showPanZoomControls);
  const canDownload = () => Boolean(svg() && controls()?.download);
  const toolbar = () => !props.purpose && Boolean(panZoom() || controls()?.copy || canDownload());
  const buttons = () => (
    <>
      {panZoom() ? <>
        <ToolbarTooltipButton id={actionId("zoom-in")} label={t("markdownRenderer.mermaid.actions.zoomInTitle")} icon="zoom-in" onSelect={() => zoom(ZOOM_STEP)} />
        <ToolbarTooltipButton id={actionId("zoom-out")} label={t("markdownRenderer.mermaid.actions.zoomOutTitle")} icon="zoom-out" onSelect={() => zoom(1 / ZOOM_STEP)} />
        <ToolbarTooltipButton id={actionId("reset")} label={t("markdownRenderer.mermaid.actions.resetViewTitle")} icon="focus-3" onSelect={fit} />
      </> : null}
      {controls()?.copy ? (
        <ToolbarTooltipButton
          id={actionId("copy")}
          label={t(copied() ? "markdownRenderer.code.actions.copiedTitle" : "markdownRenderer.mermaid.actions.copyTitle")}
          icon="file-copy"
          done={copied()}
          onSelect={() => { void copy(); }}
        />
      ) : null}
      {canDownload() ? (
        <ToolbarTooltipButton id={actionId("download")} label={t("markdownRenderer.mermaid.actions.downloadSvgTitle")} icon="download" onSelect={download} />
      ) : null}
    </>
  );
  effect(() => {
    const slot = controls()?.toolbarSlot;
    if (!slot || !toolbar()) return;
    slot(buttons);
    cleanup(() => slot(null));
  });

  return (
    <View testID={props.testID} class={cx("group w-full", props.fill && "h-full min-h-0 flex-col")}>
      {toolbar() && !controls()?.toolbarSlot ? (
        <View
          testID={part("toolbar")}
          class="h-6 flex-row items-center justify-end gap-0.5 opacity-0 transition-opacity duration-150 group-hover:opacity-100 has-focus-visible:opacity-100 pointer-coarse:opacity-100"
        >
          {buttons()}
        </View>
      ) : null}
      <View
        testID={part("block")}
        focusable={false}
        style={{ direction: "ltr" }}
        class={cx("w-full min-w-0 bg-surface-elevated", props.fill ? "min-h-0 flex-1 p-3" : "rounded-xl border border-interactive-border p-2")}
        onPress={preview}
      >
        {svg() ? (
          <View
            testID={part("viewport")}
            class={cx("relative w-full overflow-hidden rounded-lg bg-surface-elevated", props.fill && "h-full")}
            style={props.fill ? undefined : { height: height() }}
            onLayout={({ bounds }) => resize(bounds.size)}
            onTouchStart={props.purpose ? undefined : begin}
            onTouchMove={props.purpose ? undefined : move}
            onTouchEnd={props.purpose ? undefined : end}
            onTouchCancel={props.purpose ? undefined : end}
            onPinch={props.purpose ? undefined : (event) => {
              if (event.phase === "move") zoom(1 + event.delta, event.position);
            }}
            onWheel={props.purpose ? undefined : (event) => {
              if (event.modifiers.control || event.modifiers.platform) zoom(1.0015 ** -event.delta.y, event.position);
            }}
            onPanStart={!props.purpose && touchType() ? keepsTheChatStill : undefined}
            panActivation={touchType() ? undefined : WHEELS_UP_AND_DOWN_SCROLL_AROUND}
          >
            <Image
              src={image()}
              role="image"
              class="pointer-events-none absolute"
              fadeDuration={0}
              style={{
                objectFit: "contain",
                width: viewport().width * camera().scale,
                height: viewport().height * camera().scale,
                left: camera().x + viewport().width * (1 - camera().scale) / 2,
                top: camera().y + viewport().height * (1 - camera().scale) / 2,
              }}
            />
          </View>
        ) : text() ? (
          <Scroll horizontal scrollbar={false} class="w-full min-w-0" contentClass="items-start">
            <Text class={cx("select-text whitespace-pre font-mono text-surface-foreground", touchType() ? "text-[14px] leading-[26px]" : "text-[12px] leading-[23px]")}>
              {text()}
            </Text>
          </Scroll>
        ) : null}
      </View>
    </View>
  );
}
