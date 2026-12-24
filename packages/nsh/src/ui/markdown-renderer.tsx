import { platform, resource, Text, View } from "nsh";
import type { Component, JSX } from "nsh";

import type {
  MarkdownContentProps as ContentProps,
  MarkdownRendererProps as RendererProps,
  SimpleMarkdownRendererProps as SimpleProps,
} from "./markdown-renderer-impl";
import { cx } from "./class-names";

type RendererModule = {
  MarkdownRenderer: Component<RendererProps>;
  MarkdownContent: Component<ContentProps>;
  SimpleMarkdownRenderer: Component<SimpleProps>;
};

type RendererLoader = () => Promise<RendererModule>;
type LoadProps = { loadMarkdownRendererModule?: RendererLoader };
type SurfaceProps = { isMobileSurfaceRuntime?: boolean };

export type MarkdownRendererProps = RendererProps & LoadProps & SurfaceProps;
export type MarkdownContentProps = ContentProps & LoadProps;
export type SimpleMarkdownRendererProps = SimpleProps & LoadProps & SurfaceProps & { fallbackContent?: JSX.Element };

let loadedModule: RendererModule | undefined;
let pendingModule: Promise<RendererModule> | undefined;

export function loadMarkdownRenderer() {
  pendingModule ??= import("./markdown-renderer-impl").then((module: RendererModule) => {
    loadedModule = module;
    return module;
  }).catch((error) => {
    pendingModule = undefined;
    throw error;
  });
  return pendingModule;
}

function renderWhenLoaded(
  load: RendererLoader | undefined,
  render: (module: RendererModule) => JSX.Element,
  fallback: () => JSX.Element,
) {
  if (!load && loadedModule) return render(loadedModule);

  const module = resource(load ?? loadMarkdownRenderer);
  return () => {
    if (module.state() === "errored") throw module.error();
    const renderer = module();
    return renderer ? render(renderer) : fallback();
  };
}

const EMPTY_FALLBACK_CLASS = "break-words w-full min-w-0";

function emptyFallback() {
  return <View class={EMPTY_FALLBACK_CLASS} />;
}

function mobileFallback(props: Pick<MarkdownRendererProps, "content" | "variant" | "className" | "isMobileSurfaceRuntime">) {
  if (!(props.isMobileSurfaceRuntime ?? !platform.desktop) || !props.content) return emptyFallback();

  const variant = props.variant;
  const typography = variant === "tool" || variant === "reasoning"
    ? "text-[14px] leading-[23px]"
    : "text-[16px] leading-[26px]";
  return (
    <Text
      class={cx(EMPTY_FALLBACK_CLASS, "font-sans whitespace-pre-wrap text-start", typography, variant === "reasoning" && "text-surface-muted-foreground", props.className)}
      style={{ writingDirection: "auto" }}
    >
      {props.content}
    </Text>
  );
}

export function MarkdownRenderer(props: MarkdownRendererProps) {
  return renderWhenLoaded(
    props.loadMarkdownRendererModule,
    ({ MarkdownRenderer: Renderer }) => {
      const { loadMarkdownRendererModule: _load, isMobileSurfaceRuntime: _surface, ...rendererProps } = props;
      return <Renderer {...rendererProps} />;
    },
    () => mobileFallback(props),
  );
}

export function MarkdownContent(props: MarkdownContentProps) {
  return renderWhenLoaded(
    props.loadMarkdownRendererModule,
    ({ MarkdownContent: Content }) => {
      const { loadMarkdownRendererModule: _load, ...contentProps } = props;
      return <Content {...contentProps} />;
    },
    emptyFallback,
  );
}

export function SimpleMarkdownRenderer(props: SimpleMarkdownRendererProps) {
  return renderWhenLoaded(
    props.loadMarkdownRendererModule,
    ({ SimpleMarkdownRenderer: Renderer }) => {
      const { loadMarkdownRendererModule: _load, isMobileSurfaceRuntime: _surface, fallbackContent: _fallback, content: _content, ...rendererProps } = props;
      return <Renderer {...rendererProps} content={props.content} />;
    },
    () => {
      const content = props.fallbackContent;
      if (content == null) return mobileFallback(props);
      return <View>{content}</View>;
    },
  );
}
